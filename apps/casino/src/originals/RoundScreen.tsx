import {
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
	type ReactNode,
} from "react";
import { Coins, ShieldCheck, Volume2, VolumeX } from "lucide-react";
import {
	verifyArcadeRound,
	type ArcadeGame,
	type ArcadeRound,
	type DiceDirection,
	type PlinkoRisk,
} from "../../shared/arcade-math.mjs";
import * as wallet from "./wallet";
import { games } from "./games";
import { coinFormat } from "./coins";
import { presentRound } from "./RoundFeedback";
import { useGameSound } from "./gameSound";
import "./round.css";

type HistoryRound = ArcadeRound & {
	archived?: boolean;
	commitment: { commitmentId: string; serverSeedHash: string; nonce: number };
	finishedAt: string;
};
const explain = (cause: unknown) =>
	cause instanceof Error
		? cause.message
		: "Could not complete the request. Please try again.";

export function useArcadeGame(game: ArcadeGame) {
	const snapshot = useSyncExternalStore(wallet.subscribe, wallet.getSnapshot);
	const session = snapshot[game];
	const [stake, setStake] = useState("10");
	const [clientSeed, setClientSeed] = useState<string>(() =>
		crypto.randomUUID(),
	);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const guard = useRef(false);
	const sound = useGameSound(game);
	const lastCrashResult = useRef("");
	const betCoins = Number(stake);
	const canStartNew =
		snapshot.walletVersion === 2 && snapshot.walletStatus === "ready";
	const validBet =
		canStartNew &&
		Number.isSafeInteger(betCoins) &&
		betCoins > 0 &&
		betCoins <= snapshot.balance &&
		Boolean(clientSeed.trim()) &&
		!session.pending &&
		!session.activeRound;
	const history: HistoryRound[] = session.history;
	const needsCommitment =
		canStartNew &&
		!session.commitment &&
		!session.activeRound &&
		!session.pending;
	useEffect(() => {
		let mounted = true;
		if (needsCommitment)
			wallet.prepareGameCommitment(game).catch((e) => {
				if (mounted) setError(explain(e));
			});
		return () => {
			mounted = false;
		};
	}, [game, needsCommitment]);
	useEffect(() => {
		let mounted = true;
		if (wallet.getSnapshot()[game].pending)
			wallet.resumeGame(game).catch((e) => {
				if (mounted) setError(explain(e));
			});
		return () => {
			mounted = false;
		};
	}, [game]);

	function report(round: ArcadeRound | null) {
		if (
			round?.game === "crash" &&
			round.status !== "active" &&
			lastCrashResult.current !== round.roundId
		) {
			lastCrashResult.current = round.roundId;
			presentRound(round);
		}
		return round;
	}
	async function run(request: () => Promise<ArcadeRound | null>) {
		if (guard.current) return null;
		guard.current = true;
		setBusy(true);
		setError("");
		if (sound.sound) sound.unlock();
		try {
			return report(await request());
		} catch (e) {
			setError(explain(e));
			return null;
		} finally {
			guard.current = false;
			setBusy(false);
		}
	}
	const wager = () => {
		if (!validBet || !session.commitment)
			throw new Error(
				"Check your stake, client seed and round commitment.",
			);
		return {
			betCoins,
			clientSeed,
			commitmentId: session.commitment.commitmentId,
		};
	};
	return {
		balance: snapshot.balance,
		round: session.activeRound ?? history[0] ?? null,
		activeRound: session.activeRound,
		history,
		receivedAt: session.receivedAt,
		commitment: session.commitment,
		pending: session.pending,
		busy,
		validBet,
		canStartNew,
		error,
		stake,
		setStake,
		clientSeed,
		setClientSeed,
		sound,
		startCrash: (autoCashout?: number) =>
			run(() => wallet.startCrash({ ...wager(), autoCashout })),
		cashOut: () =>
			run(() => wallet.cashOutCrash(session.activeRound?.roundId ?? "")),
		refreshCrash: async () =>
			report(await wallet.refreshCrash(session.activeRound?.roundId)),
		roll: (direction: DiceDirection, target: number) =>
			run(() => wallet.playDice({ ...wager(), direction, target })),
		drop: (risk: PlinkoRisk) =>
			run(() => wallet.playPlinko({ ...wager(), risk })),
		retry: () =>
			run(async () => {
				if (wallet.getSnapshot()[game].pending)
					return wallet.resumeGame(game);
				await wallet.prepareGameCommitment(game);
				return null;
			}),
	};
}

function RoundProof({ entry }: { entry: HistoryRound }) {
	const [verified, setVerified] = useState<string>("");
	const [checking, setChecking] = useState(false);
	const fields = [
		["Committed hash", entry.commitment.serverSeedHash],
		["Revealed server seed", entry.serverSeed],
		["Client seed", entry.clientSeed],
		["Nonce", entry.nonce],
		["Stake", coinFormat.format(entry.stakeMinor / 100) + " coins"],
		["Payout", coinFormat.format(entry.payoutMinor / 100) + " coins"],
		...(entry.game === "dice"
			? [
					[
						"Prediction",
						`Roll ${entry.settings.direction} ${entry.settings.target}`,
					],
					["Roll", entry.result?.roll],
				]
			: entry.game === "plinko"
				? [
						["Risk", entry.settings.risk],
						[
							"Ball path",
							entry.result?.path
								.map((bit) => (bit ? "Right" : "Left"))
								.join(" → "),
						],
						["Bin", (entry.result?.bin ?? 0) + 1],
					]
				: [
						["Crash point", entry.result?.crashPoint + "×"],
						["Settlement", entry.result?.cashoutKind ?? "Crashed"],
						[
							"Elapsed time",
							(entry.settledAt ?? entry.startedAt) -
								entry.startedAt +
								" ms",
						],
					]),
	];
	return (
		<div className="round-proof">
			<dl>
				{fields.map(([label, value]) => (
					<div key={label}>
						<dt>{label}</dt>
						<dd>
							<code>{value}</code>
						</dd>
					</div>
				))}
			</dl>
			<button
				className="oa-secondary"
				disabled={checking}
				onClick={async () => {
					setChecking(true);
					try {
						setVerified(
							(await verifyArcadeRound(entry, entry.commitment))
								? "Verified. The seed, outcome and payout match."
								: "Verification failed.",
						);
					} catch {
						setVerified("Verification could not be completed.");
					} finally {
						setChecking(false);
					}
				}}
			>
				<ShieldCheck size={16} /> Verify round
			</button>
			<span role="status">{verified}</span>
		</div>
	);
}

export function RoundScreen({
	game,
	model,
	board,
	options,
	action,
	locked = false,
}: {
	game: ArcadeGame;
	model: ReturnType<typeof useArcadeGame>;
	board: ReactNode;
	options?: ReactNode;
	action: ReactNode;
	locked?: boolean;
}) {
	const definition = games.find((entry) => entry.id === game)!;
	const [selected, setSelected] = useState("");
	const proof =
		model.history.find((entry) => entry.roundId === selected) ??
		model.history[0];
	const disabled = Boolean(
		locked || model.busy || model.activeRound || model.pending,
	);
	const receipt = model.commitment ?? model.activeRound;
	return (
		<section className={"round-screen round-" + game}>
			<header className="round-header">
				<div>
					<span className="oa-eyebrow">In-house original</span>
					<h1>{definition.title}</h1>
					<p>{definition.description}</p>
				</div>
				<button
					className="oa-secondary"
					onClick={model.sound.toggle}
					aria-pressed={model.sound.sound}
				>
					{model.sound.sound ? (
						<Volume2 size={17} />
					) : (
						<VolumeX size={17} />
					)}{" "}
					Sound {model.sound.sound ? "on" : "off"}
				</button>
			</header>
			<div className="round-layout">
				<div className="round-board">{board}</div>
				<aside className="round-controls">
					<div className="round-control-head">
						<h2>Play round</h2>
						<span>
							<Coins size={14} />{" "}
							{coinFormat.format(model.balance)}
						</span>
					</div>
					<label className="round-field">
						Bet amount{" "}
						<span>
							<input
								type="number"
								min="1"
								step="1"
								inputMode="numeric"
								value={
									model.activeRound
										? model.activeRound.stakeMinor / 100
										: model.stake
								}
								onChange={(e) => model.setStake(e.target.value)}
								disabled={disabled}
							/>
							<small>coins</small>
						</span>
					</label>
					{options}
					{action}
					{model.error && (
						<p role="alert" className="round-error">
							{model.error}
						</p>
					)}
					{!model.busy &&
						(model.pending ||
							(model.canStartNew && model.error && !receipt)) && (
							<button
								className="oa-secondary"
								disabled={model.busy}
								onClick={() => void model.retry()}
							>
								Retry saved request
							</button>
						)}
					<div className="round-receipt">
						<h3>
							<ShieldCheck size={16} /> Provably fair
						</h3>
						<span>Server seed hash</span>
						<code>
							{receipt?.serverSeedHash || "Preparing commitment…"}
						</code>
						<label className="round-field">
							Client seed
							<input
								maxLength={128}
								value={
									model.activeRound?.clientSeed ??
									model.clientSeed
								}
								onChange={(e) =>
									model.setClientSeed(e.target.value)
								}
								disabled={disabled}
							/>
						</label>
						{receipt && <small>Nonce {receipt.nonce}</small>}
					</div>
				</aside>
			</div>
			<section className="round-history">
				<h2>Round history</h2>
				{!proof ? (
					<p>Your last 10 completed rounds will appear here.</p>
				) : (
					<>
						<div className="round-history-list">
							{model.history.map((entry) => (
								<button
									key={entry.roundId}
									aria-pressed={
										proof.roundId === entry.roundId
									}
									onClick={() => setSelected(entry.roundId)}
								>
									<span>
										#{entry.nonce}
										{entry.archived
											? " · Previous wallet"
											: ""}
									</span>
									<strong>
										{coinFormat.format(entry.multiplier)}×
									</strong>
									<small>
										{coinFormat.format(
											entry.payoutMinor / 100,
										)}{" "}
										coins
									</small>
								</button>
							))}
						</div>
						<details key={proof.roundId}>
							<summary>Round #{proof.nonce} verification</summary>
							<RoundProof entry={proof} />
						</details>
					</>
				)}
			</section>
		</section>
	);
}
