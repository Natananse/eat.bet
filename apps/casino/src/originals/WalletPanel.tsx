import {
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
	type ReactNode,
} from "react";
import { Coins, X } from "lucide-react";
import { getSnapshot, reset, resumeGame, subscribe } from "./wallet";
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

export function WalletPanel({ close }: { close: () => void }) {
	const { balance, canReset } = useSyncExternalStore(subscribe, getSnapshot);
	const [confirm, setConfirm] = useState(false);
	const [notice, setNotice] = useState("");
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		const crash = getSnapshot().crash;
		if (crash.activeRound || crash.pending)
			void resumeGame("crash").catch((e) => setNotice(e.message));
	}, []);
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
			<div className="oa-wallet-total">
				<Coins size={28} /> {coinFormat.format(balance)}{" "}
				<small>coins</small>
			</div>
			<p>
				Virtual coins are saved in this browser and have no cash value.
			</p>
			{!canReset ? (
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
		</Modal>
	);
}
