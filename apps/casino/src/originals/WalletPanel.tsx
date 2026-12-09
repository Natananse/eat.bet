import {
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
	type ReactNode,
} from "react";
import { Coins, X } from "lucide-react";
import {
	bootstrapWallet,
	getSnapshot,
	reset,
	resumeGame,
	subscribe,
} from "./wallet";
import { coinFormat } from "./coins";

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
	openAccount,
	previousTitle,
	onResume,
}: {
	close: () => void;
	accountName?: string;
	openAccount: () => void;
	previousTitle?: string;
	onResume: () => void;
}) {
	const { balance, canReset, walletStatus, walletError, walletVersion } =
		useSyncExternalStore(subscribe, getSnapshot);
	const [confirm, setConfirm] = useState(false);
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
			<p>Play coins have no cash value.</p>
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
