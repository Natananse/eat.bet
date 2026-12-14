import { presentRound } from "./RoundFeedback";
import { useGameSound } from "./gameSound";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import {
	ArrowDownToLine,
	Check,
	ChevronDown,
	Copy,
	History,
	LockKeyhole,
	Minus,
	Plus,
	ShieldCheck,
	SlidersHorizontal,
	Volume2,
	VolumeX,
} from "lucide-react";
import {
	maxMinesStakeCoins,
	minesMultiplier,
	verifyMinesRound,
} from "./fairness";
import type { MinesCommitment, MinesRound } from "./fairness";
import {
	cashOut,
	getSnapshot,
	prepareCommitment,
	resumeRound,
	revealTile,
	startRound,
	subscribe,
} from "./wallet";
import "./mines.css";

const coins = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const tiles = Array.from({ length: 25 }, (_, index) => index);
const money = (minor: number) => coins.format(minor / 100);
const times = (multiplier: number) =>
	multiplier.toLocaleString("en-US", {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	}) + "×";

function Gem() {
	return (
		<svg viewBox="0 0 48 48" aria-hidden="true" fill="none">
			<path d="M4 18 13 7h22l9 11-20 24Z" fill="var(--accent)" />
			<path d="m4 18 9-11 5 11Z" fill="var(--accent-light)" />
			<path d="m13 7 11 1-6 10Z" fill="var(--accent)" />
			<path d="m24 8 11-1-5 11Z" fill="var(--accent-deep)" />
			<path d="m35 7 9 11H30Z" fill="var(--accent-light)" />
			<path d="m4 18 14 0 6 24Z" fill="var(--accent-deep)" />
			<path d="m18 18 12 0-6 24Z" fill="var(--accent)" />
			<path d="m30 18 14 0-20 24Z" fill="var(--tile-top)" />
			<path
				d="M5 18h37M18 18l6-10 6 10"
				stroke="var(--text)"
				opacity=".55"
				strokeWidth="1.4"
			/>
		</svg>
	);
}

function MineMarker() {
	return (
		<svg viewBox="0 0 48 48" aria-hidden="true" fill="none">
			<g stroke="var(--danger)" strokeWidth="4" strokeLinecap="round">
				<path d="M24 5v8m0 22v8M5 24h8m22 0h8M10.5 10.5l5.7 5.7m15.6 15.6 5.7 5.7m0-27-5.7 5.7m-15.6 15.6-5.7 5.7" />
			</g>
			<path
				d="m24 9 11 5 5 10-5 11-11 5-11-5-5-11 5-10Z"
				fill="var(--danger-surface)"
			/>
			<path d="m24 9 11 5-12 4-10 14-5-8 5-10Z" fill="var(--danger)" />
			<path
				d="m23 18 12-4 2 10-4 8-9 3-7-5Z"
				fill="var(--danger-surface)"
			/>
			<path
				d="m18 18 5-4"
				stroke="var(--text)"
				strokeWidth="3"
				strokeLinecap="round"
			/>
		</svg>
	);
}

function TileBack() {
	return (
		<svg viewBox="0 0 54 54" aria-hidden="true" fill="none">
			<path
				d="m27 4 23 23-23 23L4 27Z"
				stroke="currentColor"
				opacity=".22"
			/>
			<path
				d="m27 11 16 16-16 16-16-16Z"
				fill="var(--bg)"
				stroke="currentColor"
				strokeWidth="1.3"
			/>
			<path
				d="m27 17 10 10-10 10-10-10Z"
				fill="var(--tile-front)"
				stroke="currentColor"
				strokeWidth="1.2"
			/>
			<path d="m27 21 6 6-6 6-6-6Z" fill="currentColor" opacity=".7" />
		</svg>
	);
}

type RevealEffect = {
	roundId: string;
	tile: number;
	hit: boolean;
	from: number;
	to: number;
};
const sparkDirections = Array.from(
	{ length: 10 },
	(_, i) =>
		({
			"--angle": i * 36 + 8 + "deg",
			"--travel": 24 + (i % 3) * 7 + "px",
			"--delay": (i % 3) * 22 + "ms",
		}) as CSSProperties,
);
function TileBurst({ hit }: { hit: boolean }) {
	return (
		<span
			className={"mg-burst " + (hit ? "mg-blast" : "mg-sparkles")}
			aria-hidden="true"
		>
			{sparkDirections.map((style, index) => (
				<i key={index} style={style} />
			))}
		</span>
	);
}

function MultiplierTicker({
	value,
	effect,
}: {
	value: number;
	effect: RevealEffect | null;
}) {
	const readout = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		const label = readout.current;
		if (!label) return;
		let frame = 0;
		const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
		// The quote and accessible text update immediately. Only the decorative digits count up.
		function finish() {
			cancelAnimationFrame(frame);
			if (label) label.textContent = times(value);
		}
		if (
			!effect ||
			motion.matches ||
			effect.to !== value ||
			effect.from >= value
		) {
			finish();
			return;
		}
		const began = performance.now(),
			from = effect.from;
		function tick(now: number) {
			if (!label) return;
			const p = Math.min(1, (now - began) / 380);
			label.textContent = times(
				from + (value - from) * (1 - (1 - p) ** 3),
			);
			if (p < 1) frame = requestAnimationFrame(tick);
		}
		frame = requestAnimationFrame(tick);
		motion.addEventListener("change", finish);
		return () => {
			cancelAnimationFrame(frame);
			motion.removeEventListener("change", finish);
		};
	}, [value, effect]);
	return (
		<strong
			className={
				effect && !effect.hit ? "mg-ticker mg-ticker-win" : "mg-ticker"
			}
		>
			<span aria-hidden="true" ref={readout}>
				{times(value)}
			</span>
			<span className="mg-sr">{times(value)}</span>
		</strong>
	);
}

function CommitHash({ commitment }: { commitment: MinesCommitment | null }) {
	const [copied, setCopied] = useState("");
	const [copyError, setCopyError] = useState("");
	async function copy() {
		if (!commitment) return;
		try {
			await navigator.clipboard.writeText(commitment.serverSeedHash);
			setCopied(commitment.commitmentId);
			setCopyError("");
		} catch {
			setCopyError(commitment.commitmentId);
		}
	}
	return (
		<div className="mg-hash">
			<div className="mg-hash-label">
				<span>
					<LockKeyhole size={13} /> Server seed hash
				</span>
				{commitment && (
					<button
						type="button"
						onClick={copy}
						aria-label="Copy server seed hash"
					>
						{copied === commitment.commitmentId ? (
							<Check size={14} />
						) : (
							<Copy size={14} />
						)}
					</button>
				)}
			</div>
			<code>{commitment?.serverSeedHash || "Preparing commitment…"}</code>
			{commitment && (
				<span className="mg-sr" role="status">
					{copied === commitment.commitmentId
						? "Server seed hash copied."
						: ""}
				</span>
			)}
			{commitment && copyError === commitment.commitmentId && (
				<small>Select the hash to copy it.</small>
			)}
		</div>
	);
}

function Proof({
	round,
	commitment,
	seed,
	setSeed,
}: {
	round?: MinesRound;
	commitment: MinesCommitment | null;
	seed: string;
	setSeed: (value: string) => void;
}) {
	const [verification, setVerification] = useState<{
		id: string;
		message: string;
	}>({ id: "", message: "" });
	const terminal = round && round.status !== "active";
	const proof = commitment ?? round;
	async function verify() {
		if (!round || !terminal) return;
		setVerification({ id: round.roundId, message: "Checking…" });
		try {
			const valid = await verifyMinesRound(
				round,
				commitment ?? undefined,
			);
			setVerification({
				id: round.roundId,
				message: valid
					? "Verified. The seed, mine positions and payout match."
					: "Verification failed. The proof does not match this round.",
			});
		} catch {
			setVerification({
				id: round.roundId,
				message: "Verification is unavailable in this browser.",
			});
		}
	}
	return (
		<div className="mg-proof-body">
			<p>
				The server publishes its seed hash before each bet. After the
				round, verify the revealed seed, mine positions and payout in
				your browser.
			</p>
			<div className="mg-proof-fields">
				<label>
					Client seed
					{round ? (
						<code>{round.clientSeed}</code>
					) : (
						<input
							value={seed}
							maxLength={128}
							onChange={(e) => setSeed(e.target.value)}
							spellCheck={false}
							autoComplete="off"
						/>
					)}
				</label>
				<div>
					<span>Nonce</span>
					<code>{proof?.nonce ?? "Pending"}</code>
				</div>
				<div className="mg-proof-wide">
					<span>SHA-256 commitment</span>
					<code>
						{proof?.serverSeedHash ?? "Preparing commitment…"}
					</code>
				</div>
				{terminal && (
					<>
						<div className="mg-proof-wide">
							<span>Revealed server seed</span>
							<code>{round.serverSeed}</code>
						</div>
						<div className="mg-proof-wide">
							<span>
								Mine positions <small>(tiles 1–25)</small>
							</span>
							<code>
								{round.mines
									?.map((tile) => tile + 1)
									.join(", ")}
							</code>
						</div>
					</>
				)}
			</div>
			{terminal && (
				<div className="mg-verify">
					<button
						type="button"
						className="mg-secondary"
						onClick={verify}
					>
						<ShieldCheck size={15} /> Verify round
					</button>
					<span role="status">
						{verification.id === round.roundId &&
							verification.message}
					</span>
				</div>
			)}
		</div>
	);
}

export function Mines() {
	const {
		balance,
		activeRound,
		history,
		commitment,
		pending,
		walletVersion,
		walletStatus,
	} = useSyncExternalStore(subscribe, getSnapshot);
	const canStartNew = walletStatus === "ready" && walletVersion === 2;
	const [stake, setStake] = useState("10");
	const [mineCount, setMineCount] = useState(3);
	const [clientSeed, setClientSeed] = useState(() => {
		const bytes = crypto.getRandomValues(new Uint8Array(12));
		return Array.from(bytes, (n) => n.toString(16).padStart(2, "0")).join(
			"",
		);
	});
	const [error, setError] = useState("");
	const [prepareError, setPrepareError] = useState("");
	const [working, setWorking] = useState(false);
	const [focusTile, setFocusTile] = useState(0);
	const [revealEffect, setRevealEffect] = useState<RevealEffect | null>(null);
	const [proofId, setProofId] = useState("");
	const lock = useRef(false);
	const board = useRef<HTMLDivElement>(null);
	const fairPanel = useRef<HTMLDetailsElement>(null);
	const { sound, toggle, unlock, play } = useGameSound("mines");

	useEffect(() => {
		let live = true;
		if (getSnapshot().pending)
			void resumeRound().catch((e) => {
				if (live) setError(e.message || "Could not resume the round.");
			});
		return () => {
			live = false;
		};
	}, []);
	useEffect(() => {
		let live = true;
		if (canStartNew && !activeRound && !commitment && !pending) {
			setPrepareError("");
			void prepareCommitment().catch((e) => {
				if (live)
					setPrepareError(
						e.message || "Could not prepare the next commitment.",
					);
			});
		}
		return () => {
			live = false;
		};
	}, [canStartNew, activeRound, commitment, pending]);

	const shown = activeRound || history[0];
	const active = Boolean(activeRound);
	const effect =
		revealEffect?.roundId === shown?.roundId ? revealEffect : null;
	const displayedCommitment = commitment || activeRound;
	const historicalProof = history.find((r) => r.roundId === proofId);
	const proofRound = historicalProof || activeRound || undefined;
	const maximumBet = Math.min(
		maxMinesStakeCoins(mineCount),
		Math.floor(balance),
	);
	const stakeCoins = Number(stake);
	const validStake =
		/^\d+$/.test(stake) &&
		Number.isSafeInteger(stakeCoins) &&
		stakeCoins >= 1 &&
		stakeCoins <= maximumBet;
	const validSeed =
		clientSeed.trim().length > 0 &&
		!/[\u0000-\u001f\u007f]/.test(clientSeed);
	const safeCount = shown
		? shown.revealed.length - (shown.status === "lost" ? 1 : 0)
		: 0;
	const boardMines = shown?.mineCount ?? mineCount;
	const safeLeft = 25 - boardMines - safeCount;
	const busy = working || Boolean(pending);
	const locked = active || busy;
	const nextMineCount = activeRound?.mineCount ?? mineCount;
	const nextSafeCount = activeRound?.revealed.length ?? 0;
	const nextMultiplier = minesMultiplier(nextMineCount, nextSafeCount + 1);
	const allSafe = shown?.status === "cashed_out" && safeLeft === 0;
	const announcement = activeRound
		? safeCount
			? `${safeCount} ${safeCount === 1 ? "gem" : "gems"} found. Cash out ${money(activeRound.cashoutMinor)} coins or pick another tile.`
			: "Round started. Pick a tile."
		: shown?.status === "lost"
			? "Mine hit. The round has ended."
			: shown
				? `${allSafe ? "All gems found" : "Cashed out"}. You received ${money(shown.payoutMinor)} coins.`
				: "Set your bet to start a round.";

	function showProof(id = "") {
		setProofId(id);
		if (fairPanel.current) {
			fairPanel.current.open = true;
			fairPanel.current.scrollIntoView({ block: "nearest" });
			fairPanel.current
				.querySelector("summary")
				?.focus({ preventScroll: true });
		}
	}
	async function run(work: () => Promise<void>) {
		if (lock.current) return;
		lock.current = true;
		setWorking(true);
		setError("");
		try {
			await work();
		} catch (e) {
			setError(
				e instanceof Error
					? e.message
					: "The request could not be completed.",
			);
		} finally {
			lock.current = false;
			setWorking(false);
		}
	}
	function start() {
		if (!canStartNew || !commitment || locked || !validStake || !validSeed)
			return;
		if (sound) unlock();
		void run(async () => {
			await startRound(
				stakeCoins,
				mineCount,
				clientSeed,
				commitment.commitmentId,
			);
			setProofId("");
			setFocusTile(0);
			setRevealEffect(null);
			requestAnimationFrame(() =>
				board.current?.querySelector("button")?.focus(),
			);
		});
	}
	function pick(tile: number) {
		if (!activeRound || busy || activeRound.revealed.includes(tile)) return;
		if (sound) unlock();
		void run(async () => {
			const result = await revealTile(tile);
			// Trigger effects only for the confirmed click. Restoring a saved proof leaves its board still.
			if (result.revealed.includes(tile)) {
				setRevealEffect({
					roundId: result.roundId,
					tile,
					hit:
						result.status === "lost" &&
						result.mines?.includes(tile) === true,
					from: activeRound.multiplier,
					to: result.multiplier,
				});
			}
			if (result.status !== "active") setProofId(result.roundId);
			if (result.status === "active") play("tick");
			else presentRound({ ...result, game: "mines" });
		});
	}
	function collect() {
		if (!activeRound?.revealed.length || busy) return;
		if (sound) unlock();
		void run(async () => {
			const result = await cashOut();
			setProofId(result.roundId);
			presentRound({ ...result, game: "mines" });
		});
	}
	function boardKeys(e: KeyboardEvent<HTMLButtonElement>, index: number) {
		const next: Record<string, number> = {
			ArrowRight: (index + 1) % 25,
			ArrowLeft: (index + 24) % 25,
			ArrowDown: (index + 5) % 25,
			ArrowUp: (index + 20) % 25,
			Home: 0,
			End: 24,
		};
		if (!(e.key in next)) return;
		e.preventDefault();
		board.current?.querySelectorAll("button")[next[e.key]]?.focus();
	}

	return (
		<section className="mines-game" aria-labelledby="mg-title">
			<header className="mg-heading">
				<div className="mg-title-mark">
					<Gem />
				</div>
				<div>
					<h1 id="mg-title">Mines</h1>
					<p>Find gems and cash out before you hit a mine.</p>
				</div>
				<button
					type="button"
					className="mg-sound"
					onClick={toggle}
					aria-pressed={sound}
					aria-label={sound ? "Mute game sound" : "Enable game sound"}
					title={sound ? "Mute sound" : "Enable sound"}
				>
					{sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
				</button>
			</header>

			<div className={"mg-play" + (effect?.hit ? " mg-impact" : "")}>
				<section className="mg-field" aria-label="Minefield">
					<header className="mg-field-header">
						<div
							className={
								"mg-board-state" + (active ? " is-live" : "")
							}
						>
							<i />
							{active
								? "Round live"
								: shown
									? "Round complete"
									: "Ready to play"}
						</div>
						<div className="mg-board-counts">
							<span title="Mines">
								<MineMarker />
								{boardMines}
								<span className="mg-sr"> mines</span>
							</span>
							<span title="Gems remaining">
								<Gem />
								{safeLeft}
								<span className="mg-sr"> gems remaining</span>
							</span>
						</div>
					</header>
					<div
						className="mg-grid"
						ref={board}
						role="group"
						aria-label="25 tiles. Use the arrow keys to move between tiles."
					>
						{tiles.map((index) => {
							const revealed = shown?.revealed.includes(index);
							const mine = Boolean(shown?.mines?.includes(index));
							const hit = mine && revealed;
							const fresh = effect?.tile === index;
							const marker = mine
								? "mine"
								: revealed
									? "gem"
									: "hidden";
							return (
								<button
									key={index}
									type="button"
									tabIndex={
										shown && index === focusTile ? 0 : -1
									}
									onFocus={() => setFocusTile(index)}
									aria-disabled={
										!active || busy || Boolean(revealed)
									}
									aria-label={`Tile ${index + 1}, ${hit ? "detonated mine" : marker === "hidden" ? "covered" : marker}`}
									onClick={() => pick(index)}
									onKeyDown={(e) => boardKeys(e, index)}
									className={`mg-tile mg-${marker}${hit ? " is-hit" : ""}${revealed ? " is-revealed" : ""}${fresh ? " mg-fresh" : ""}`}
								>
									<span
										className={
											"mg-card" +
											(marker !== "hidden"
												? " is-open"
												: "")
										}
										aria-hidden="true"
									>
										<span className="mg-face mg-cover">
											<TileBack />
										</span>
										<span className="mg-face mg-under">
											{mine ? (
												<MineMarker />
											) : revealed ? (
												<Gem />
											) : null}
										</span>
									</span>
									{fresh && <TileBurst hit={Boolean(hit)} />}
								</button>
							);
						})}
					</div>
					<footer
						className={
							"mg-board-note" +
							(shown?.status === "lost" ? " is-loss" : "")
						}
						role="status"
						aria-live="polite"
					>
						{shown?.status === "lost" ? (
							<MineMarker />
						) : shown?.status === "cashed_out" ? (
							<Check size={16} />
						) : (
							<Gem />
						)}
						<span>{announcement}</span>
						{shown && !active && (
							<button
								type="button"
								onClick={() => showProof(shown.roundId)}
							>
								View proof
							</button>
						)}
					</footer>
				</section>

				<section className="mg-controls" aria-label="Round controls">
					<h2>
						<SlidersHorizontal size={17} /> Round controls
					</h2>
					<div className="mg-control-group">
						<label htmlFor="mg-bet">
							Bet amount <span>coins</span>
						</label>
						<div className="mg-stake-control">
							<input
								id="mg-bet"
								type="text"
								inputMode="numeric"
								pattern="[0-9]*"
								disabled={locked}
								value={
									activeRound
										? String(activeRound.stakeMinor / 100)
										: stake
								}
								onChange={(e) => setStake(e.target.value)}
								aria-describedby="mg-bet-help"
							/>
							<button
								type="button"
								disabled={locked || maximumBet < 1}
								aria-label="½ — halve bet"
								onClick={() =>
									setStake(
										String(
											Math.max(
												1,
												Math.min(
													maximumBet,
													Math.floor(
														(stakeCoins || 1) / 2,
													),
												),
											),
										),
									)
								}
							>
								½
							</button>
							<button
								type="button"
								disabled={locked || maximumBet < 1}
								aria-label="2× — double bet"
								onClick={() =>
									setStake(
										String(
											Math.max(
												1,
												Math.min(
													maximumBet,
													(Number.isSafeInteger(
														stakeCoins,
													)
														? stakeCoins
														: 1) * 2,
												),
											),
										),
									)
								}
							>
								2×
							</button>
						</div>
						<small
							id="mg-bet-help"
							className={
								!locked && !validStake ? "mg-invalid" : ""
							}
						>
							{maximumBet < 1 && !active
								? "At least 1 coin is needed to start."
								: !locked && !validStake
									? `Enter a whole number between 1 and ${coins.format(maximumBet)}.`
									: `Available · ${coins.format(balance)} coins`}
						</small>
					</div>
					<div className="mg-control-group">
						<label htmlFor="mg-mines">
							Mines <span>of 25 tiles</span>
						</label>
						<div className="mg-count-control">
							<button
								type="button"
								aria-label="Fewer mines"
								disabled={locked || mineCount <= 1}
								onClick={() => setMineCount((n) => n - 1)}
							>
								<Minus size={16} />
							</button>
							<div>
								<MineMarker />
								<select
									id="mg-mines"
									disabled={locked}
									value={activeRound?.mineCount ?? mineCount}
									onChange={(e) =>
										setMineCount(Number(e.target.value))
									}
								>
									{tiles.slice(1).map((n) => (
										<option key={n} value={n}>
											{n}
										</option>
									))}
								</select>
								<ChevronDown size={13} />
							</div>
							<button
								type="button"
								aria-label="More mines"
								disabled={locked || mineCount >= 24}
								onClick={() => setMineCount((n) => n + 1)}
							>
								<Plus size={16} />
							</button>
						</div>
					</div>
					<div className="mg-returns">
						<div>
							<span>Current multiplier</span>
							<MultiplierTicker
								key={
									effect
										? effect.roundId + "." + effect.tile
										: "steady"
								}
								value={
									activeRound?.multiplier ??
									(shown?.status === "cashed_out"
										? shown.multiplier
										: 1)
								}
								effect={effect}
							/>
						</div>
						<div>
							<span>Next gem</span>
							<b>{times(nextMultiplier)}</b>
						</div>
					</div>
					{active ? (
						<button
							type="button"
							className="mg-primary"
							disabled={busy || !activeRound?.revealed.length}
							onClick={collect}
						>
							<ArrowDownToLine size={17} />
							Cash out
							{activeRound &&
								activeRound.revealed.length > 0 &&
								` · ${money(activeRound.cashoutMinor)}`}
						</button>
					) : (
						<button
							type="button"
							className="mg-primary"
							onClick={start}
							disabled={
								!canStartNew ||
								busy ||
								!commitment ||
								!validStake ||
								!validSeed
							}
						>
							{working || pending ? "Starting…" : "Start round"}
						</button>
					)}
					{!active && !validSeed && (
						<small className="mg-invalid">
							Enter a valid client seed in Fairness details.
						</small>
					)}
					{pending && !working && !error && (
						<button
							type="button"
							className="mg-secondary"
							onClick={() =>
								void run(async () => {
									await resumeRound();
								})
							}
						>
							Resume pending request
						</button>
					)}
					{(error || prepareError) && (
						<div className="mg-error" role="alert">
							{error || prepareError}
							{(pending ||
								(canStartNew && !commitment && !active)) && (
								<button
									type="button"
									disabled={working}
									onClick={() =>
										void run(async () => {
											setPrepareError("");
											if (getSnapshot().pending)
												await resumeRound();
											else await prepareCommitment();
										})
									}
								>
									Retry
								</button>
							)}
						</div>
					)}
					<div className="mg-commit">
						<CommitHash commitment={displayedCommitment} />
						<div className="mg-commit-footer">
							<span>
								Nonce {displayedCommitment?.nonce ?? "—"}
							</span>
							<button type="button" onClick={() => showProof()}>
								Fairness details <ChevronDown size={13} />
							</button>
						</div>
					</div>
				</section>
			</div>

			<details className="mg-details" ref={fairPanel}>
				<summary>
					<ShieldCheck size={18} />
					<span>Provably fair</span>
					<ChevronDown size={17} />
				</summary>
				<div className="mg-fair-content">
					<label className="mg-proof-select">
						Round
						<select
							value={proofRound && proofId ? proofId : ""}
							onChange={(e) => setProofId(e.target.value)}
						>
							<option value="">
								{active ? "Current round" : "Next round"}
							</option>
							{history.map((r) => (
								<option value={r.roundId} key={r.roundId}>
									Nonce {r.nonce}
									{r.archived
										? " · Previous wallet"
										: ""} ·{" "}
									{r.status === "lost"
										? "Mine hit"
										: "Cashed out"}
								</option>
							))}
						</select>
					</label>
					<Proof
						round={proofRound}
						commitment={
							historicalProof?.commitment || displayedCommitment
						}
						seed={clientSeed}
						setSeed={setClientSeed}
					/>
				</div>
			</details>
			<section className="mg-history" aria-labelledby="mg-history-title">
				<h2 id="mg-history-title">
					<History size={18} />{" "}
					{history.some((r) => r.archived) ? (
						"Round history"
					) : (
						<>
							Recent rounds<span>Last 10</span>
						</>
					)}
				</h2>
				{history.length === 0 ? (
					<p>Your completed rounds will appear here.</p>
				) : (
					<div className="mg-history-scroll">
						<table>
							<thead>
								<tr>
									<th>Nonce</th>
									<th>Result</th>
									<th>Bet</th>
									<th>Payout</th>
									<th>
										<span className="mg-sr">
											Fairness proof
										</span>
									</th>
								</tr>
							</thead>
							<tbody>
								{history.map((r) => (
									<tr key={r.roundId}>
										<td>
											#{r.nonce}
											{r.archived && (
												<small>Previous wallet</small>
											)}
										</td>
										<td>
											<span
												className={
													r.status === "lost"
														? "mg-loss-tag"
														: "mg-win-tag"
												}
											>
												{r.status === "lost"
													? "Mine hit"
													: "Cashed out"}
											</span>
											<small>
												{r.mineCount}{" "}
												{r.mineCount === 1
													? "mine"
													: "mines"}{" "}
												· {times(r.multiplier)}
											</small>
										</td>
										<td>{money(r.stakeMinor)}</td>
										<td>{money(r.payoutMinor)}</td>
										<td>
											<button
												type="button"
												aria-label={`View fairness proof for nonce ${r.nonce}${r.archived ? ", previous wallet" : ""}`}
												onClick={() =>
													showProof(r.roundId)
												}
											>
												Proof <ChevronDown size={12} />
											</button>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
			</section>
		</section>
	);
}

export default Mines;
