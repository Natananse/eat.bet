import {
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
	type ReactNode,
} from "react";
import { Coins, Volume2, VolumeX, X } from "lucide-react";
import {
	bootstrapWallet,
	getSnapshot,
	reset,
	resumeGame,
	subscribe,
} from "./wallet";
import { coinFormat } from "./coins";
import { SessionFigures } from "./Lobby";
import type { LobbySession } from "./lobbySession";
import { useGameSound } from "./gameSound";

export function Modal({
	title,
	close,
	children,
}: {
	title: string;
	close: () => void;
	children: ReactNode;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		const dialog = ref.current!;
		dialog.showModal();
		return () => dialog.close();
	}, []);
	return (
		<dialog
			ref={ref}
			className="oa-modal"
			aria-label={title}
			onCancel={(event) => {
				event.preventDefault();
				close();
			}}
			onClick={(event) => {
				if (event.target === event.currentTarget) close();
			}}
		>
			<div className="oa-modal-inner">
				<button
					className="oa-icon oa-modal-close"
					aria-label="Close"
					onClick={close}
				>
					<X size={18} />
				</button>
				<h2>{title}</h2>
				{children}
			</div>
		</dialog>
	);
}

export function WalletPanel({
	close,
	accountName,
	session,
	initialReset,
	openAccount,
	previousTitle,
	onResume,
}: {
	close: () => void;
	accountName?: string;
	session: LobbySession;
	initialReset: boolean;
	openAccount: () => void;
	previousTitle?: string;
	onResume: () => void;
}) {
	const { balance, canReset, walletStatus, walletError, walletVersion } =
		useSyncExternalStore(subscribe, getSnapshot);
	const [confirm, setConfirm] = useState(initialReset);
	const { sound, toggle } = useGameSound("arcade");
	const [notice, setNotice] = useState("");
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		const crash = getSnapshot().crash;
		if (walletStatus === "ready" && (crash.activeRound || crash.pending))
			void resumeGame("crash").catch((e) => setNotice(e.message));
	}, [walletStatus]);
	async function resetCoins() {
		try {
			setBusy(true);
			await reset();
			setConfirm(false);
			setNotice("Your wallet has been reset.");
		} catch (error) {
			setNotice(
				error instanceof Error
					? error.message
					: "Could not reset the wallet.",
			);
		} finally {
			setBusy(false);
		}
	}
	return (
		<Modal title="Play wallet" close={close}>
			{walletStatus === "ready" ? (
				<div className="oa-wallet-total">
					<Coins size={25} /> {coinFormat.format(balance)}{" "}
					<small>play coins</small>
				</div>
			) : walletStatus === "error" ? (
				<div role="alert">
					<p>{walletError || "The play wallet could not load."}</p>
					<button
						className="oa-secondary"
						onClick={() => void bootstrapWallet().catch(() => {})}
					>
						Retry wallet
					</button>
				</div>
			) : (
				<p role="status">Loading your play wallet…</p>
			)}
			<p>Play coins - no cash value</p>
			<section
				className="premium-wallet-session"
				aria-label="Session summary"
			>
				<h3>Session summary</h3>
				<SessionFigures
					session={session}
					ready={walletStatus === "ready"}
				/>
			</section>
			{walletVersion === 1 && previousTitle && (
				<div role="status">
					<p>Finish your previous round to open the server wallet.</p>
					<button
						type="button"
						className="oa-secondary"
						onClick={onResume}
					>
						Resume {previousTitle}
					</button>
				</div>
			)}
			{walletStatus !== "ready" ||
			walletVersion === 1 ? null : !canReset ? (
				<p>
					Finish or resume your open round before resetting the
					wallet.
				</p>
			) : confirm ? (
				<>
					<p>Reset your balance to 1,000 coins?</p>
					<div className="oa-actions">
						<button
							className="oa-primary"
							onClick={() => void resetCoins()}
							disabled={busy}
						>
							Confirm reset
						</button>
						<button
							className="oa-secondary"
							onClick={() => setConfirm(false)}
						>
							Cancel
						</button>
					</div>
				</>
			) : (
				<button
					className="oa-secondary"
					onClick={() => {
						setNotice("");
						setConfirm(true);
					}}
				>
					Reset wallet
				</button>
			)}
			{notice && <p role="status">{notice}</p>}
			<div className="premium-wallet-setting">
				<span>Arcade sound</span>
				<button
					type="button"
					className="oa-secondary"
					aria-pressed={sound}
					aria-label={
						sound ? "Mute arcade sound" : "Enable arcade sound"
					}
					onClick={toggle}
				>
					{sound ? <Volume2 size={16} /> : <VolumeX size={16} />}{" "}
					{sound ? "Mute arcade sound" : "Enable arcade sound"}
				</button>
			</div>
			<div className="oa-wallet-account">
				<button
					type="button"
					className="oa-secondary"
					onClick={openAccount}
				>
					{accountName ? "My account" : "Log in"}
				</button>
				{accountName && <span>{accountName}</span>}
			</div>
		</Modal>
	);
}
