import { useEffect, useId, useRef, useState } from "react";
import { api } from "./api.js";
import "./game.css";

// Keep the same draw request when a player reopens a game after a lost response.
const pendingDraws = new Map();
const fundingDrafts = new Map();
const format = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
const credits = (minor) => format.format(minor / 100);

function stakeInMinor(value) {
	const text = value.trim();
	if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return 0;
	const [whole, fraction = ""] = text.split(".");
	const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
	return Number.isSafeInteger(minor) ? minor : 0;
}

function quickPick(poolSize, count) {
	const pool = Array.from({ length: poolSize }, (_, index) => index + 1);
	for (let index = 0; index < count; index++) {
		const swap = index + Math.floor(Math.random() * (poolSize - index));
		[pool[index], pool[swap]] = [pool[swap], pool[index]];
	}
	return pool.slice(0, count).sort((a, b) => a - b);
}

export function Game({
	game,
	playerId,
	onClose,
	balance,
	onWallet,
	onSettled,
}) {
	const dialog = useRef(null);
	const busy = useRef(false);
	const resultHeading = useRef(null);
	const id = useId();
	const drawKey = playerId + "/" + game.id;
	const saved = pendingDraws.get(drawKey);
	const draft = fundingDrafts.get(drawKey);
	const [numbers, setNumbers] = useState(() => saved?.body.numbers ?? draft?.numbers ?? []);
	const [stake, setStake] = useState(() =>
		saved ? String(saved.body.stakeMinor / 100) : draft?.stake ?? "1",
	);
	const [retry, setRetry] = useState(Boolean(saved));
	const [loading, setLoading] = useState(false);
	const [result, setResult] = useState(null);
	const [error, setError] = useState("");
	const [rules, setRules] = useState(null);
	const [rulesError, setRulesError] = useState("");
	const [rulesAttempt, setRulesAttempt] = useState(0);

	useEffect(() => {
		fundingDrafts.delete(drawKey);
	}, [drawKey]);

	function fundStake() {
		fundingDrafts.set(drawKey, { numbers, stake });
		onWallet();
	}

	useEffect(() => {
		const node = dialog.current;
		const opener = document.activeElement;
		const overflow = document.body.style.overflow;
		node.showModal();
		document.body.style.overflow = "hidden";
		return () => {
			node.close();
			document.body.style.overflow = overflow;
			if (opener?.isConnected) opener.focus({ preventScroll: true });
		};
	}, []);

	useEffect(() => {
		let current = true;
		api("/rules")
			.then((data) => {
				if (current) {
					setRules(data);
					setRulesError("");
				}
			})
			.catch((err) => {
				if (current)
					setRulesError(err.message || "Could not load game rules.");
			});
		return () => {
			current = false;
		};
	}, [rulesAttempt]);

	useEffect(() => {
		if (result) resultHeading.current?.focus();
	}, [result]);

	const stakeMinor = stakeInMinor(stake);
	const minStake = rules?.minStakeMinor ?? 1;
	const maxStake = rules?.maxStakeMinor ?? Number.MAX_SAFE_INTEGER;
	const validStake = stakeMinor >= minStake && stakeMinor <= maxStake;
	const needsCredit =
		!retry && (balance < minStake || (validStake && balance < stakeMinor));
	const atLimit = rules && numbers.length >= rules.maxPicks;

	function edit() {
		pendingDraws.delete(drawKey);
		setRetry(false);
		setError("");
		setResult(null);
	}

	function toggle(number) {
		if (busy.current) return;
		const selected = numbers.includes(number);
		if (!selected && atLimit) return;
		edit();
		setNumbers(
			selected
				? numbers.filter((n) => n !== number)
				: [...numbers, number].sort((a, b) => a - b),
		);
	}

	async function play() {
		if (
			busy.current ||
			!numbers.length ||
			!validStake ||
			needsCredit ||
			!rules
		)
			return;
		const attempt = pendingDraws.get(drawKey) ?? {
			key: crypto.randomUUID(),
			body: { gameId: game.id, numbers, stakeMinor },
		};
		pendingDraws.set(drawKey, attempt);
		busy.current = true;
		setLoading(true);
		setResult(null);
		setError("");
		let round;
		try {
			round = await api("/bets", attempt.body, attempt.key);
		} catch (err) {
			const uncertain =
				!err.status || err.status >= 500 || err.status === 408;
			setError(
				uncertain
					? "The draw was not confirmed. Retry to check the same draw."
					: err.message || "The draw could not start.",
			);
			if (!uncertain) pendingDraws.delete(drawKey);
			setRetry(uncertain);
			return;
		} finally {
			busy.current = false;
			setLoading(false);
		}
		pendingDraws.delete(drawKey);
		setRetry(false);
		setResult(round);
		onSettled?.(round);
	}

	const payoutRows = Object.entries(
		rules?.payoutTable?.[numbers.length || 1] ?? {},
	).sort(([a], [b]) => Number(a) - Number(b));
	return (
		<dialog
			className="keno-dialog"
			ref={dialog}
			aria-labelledby={id + "-title"}
			onCancel={(event) => {
				event.preventDefault();
				onClose();
			}}
			onClick={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			<div className="keno-sheet">
				<header className="keno-header">
					{game.image && (
						<img src={game.image} alt="" width="48" height="48" />
					)}
					<div>
						<h2 id={id + "-title"}>{game.name}</h2>
						<p>Original eat.bet draw · Test credits</p>
					</div>
					<button
						className="keno-close"
						type="button"
						onClick={onClose}
						aria-label="Close game"
					>
						×
					</button>
				</header>
				{!rules ? (
					<div className="keno-load" role="status">
						{rulesError || "Loading game rules…"}
						{rulesError && (
							<button
								type="button"
								onClick={() => {
									setRulesError("");
									setRulesAttempt((n) => n + 1);
								}}
							>
								Retry
							</button>
						)}
					</div>
				) : (
					<div className="keno-layout">
						<section
							className="keno-board"
							aria-labelledby={id + "-pick"}
						>
							<div className="keno-board-heading">
								<h3 id={id + "-pick"}>Pick your numbers</h3>
								<span>
									{numbers.length} / {rules.maxPicks} picked
								</span>
							</div>
							<div className="keno-tools">
								<button
									type="button"
									disabled={loading}
									onClick={() => {
										edit();
										setNumbers(
											quickPick(
												rules.poolSize,
												numbers.length ||
													Math.min(5, rules.maxPicks),
											),
										);
									}}
								>
									Quick pick
								</button>
								<button
									type="button"
									disabled={loading || !numbers.length}
									onClick={() => {
										edit();
										setNumbers([]);
									}}
								>
									Clear picks
								</button>
							</div>
							<div
								className="keno-numbers"
								role="group"
								aria-label="Keno numbers"
								aria-busy={loading}
							>
								{Array.from(
									{ length: rules.poolSize },
									(_, i) => {
										const n = i + 1;
										const picked = numbers.includes(n);
										const drawn = result?.draw.includes(n);
										return (
											<button
												key={n}
												type="button"
												aria-pressed={picked}
												aria-label={
													drawn
														? n +
															(picked
																? ", matched"
																: ", drawn")
														: String(n)
												}
												data-drawn={Boolean(drawn)}
												disabled={
													loading ||
													(!picked && atLimit)
												}
												onClick={() => toggle(n)}
											>
												{n}
											</button>
										);
									},
								)}
							</div>
							{result && (
								<section
									className="keno-result"
									aria-live="polite"
								>
									<h3 ref={resultHeading} tabIndex={-1}>
										{result.hits}{" "}
										{result.hits === 1
											? "match"
											: "matches"}{" "}
										· {credits(result.payoutMinor)} credits
										returned
									</h3>
									<p>Drawn numbers</p>
									<div className="keno-draw">
										{result.draw.map((n) => (
											<span
												key={n}
												data-hit={result.numbers.includes(
													n,
												)}
											>
												{n}
											</span>
										))}
									</div>
								</section>
							)}
						</section>
						<section
							className="keno-ticket"
							aria-label="Draw ticket"
						>
							<div className="keno-balance">
								<span>Balance</span>
								<strong>{credits(balance)} credits</strong>
							</div>
							<label htmlFor={id + "-stake"}>
								Stake in credits
							</label>
							<input
								id={id + "-stake"}
								type="text"
								inputMode="decimal"
								value={stake}
								disabled={loading}
								aria-invalid={!validStake}
								onChange={(event) => {
									edit();
									setStake(event.target.value);
								}}
							/>
							{!validStake && (
								<p className="keno-message">
									Enter a stake of at least{" "}
									{credits(minStake)} credits
									{maxStake < Number.MAX_SAFE_INTEGER
										? " and at most " +
											credits(maxStake) +
											" credits"
										: ""}
									, with up to two decimal places.
								</p>
							)}
							<p className="keno-picks">
								{numbers.length
									? "Your picks: " + numbers.join(", ")
									: "Choose at least one number to play."}
							</p>
							{error && (
								<p className="keno-error" role="alert">
									{error}
								</p>
							)}
							{needsCredit && (
								<p className="keno-message">
									Add test credits to cover your stake.
								</p>
							)}
							{needsCredit ? (
								<button
									type="button"
									className="keno-primary"
									onClick={fundStake}
								>
									Add test credits
								</button>
							) : (
								<button
									type="button"
									className="keno-primary"
									disabled={
										loading ||
										!validStake ||
										!numbers.length
									}
									onClick={play}
								>
									{loading
										? "Drawing…"
										: retry
											? "Retry draw"
											: result
												? "Play again"
												: "Play draw"}
								</button>
							)}
							<details className="keno-rules">
								<summary>Rules and payouts</summary>
								<p>
									Pick 1 to {rules.maxPicks} numbers from 1 to{" "}
									{rules.poolSize}. Each round draws{" "}
									{rules.drawCount} different numbers. Matches
									and your stake determine the return.
								</p>
								<table>
									<caption>
										Returns for {numbers.length || 1}{" "}
										{numbers.length > 1 ? "picks" : "pick"}
									</caption>
									<thead>
										<tr>
											<th scope="col">Matches</th>
											<th scope="col">Return</th>
										</tr>
									</thead>
									<tbody>
										{payoutRows.map(
											([hits, multiplier]) => (
												<tr key={hits}>
													<td>{hits}</td>
													<td>{multiplier}× stake</td>
												</tr>
											),
										)}
									</tbody>
								</table>
								<p>
									Unlisted matches return 0 credits. Payouts
									include the stake.
								</p>
							</details>
						</section>
					</div>
				)}
			</div>
		</dialog>
	);
}

export default Game;
