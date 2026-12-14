import {
	useEffect,
	useState,
	useSyncExternalStore,
	type CSSProperties,
} from "react";
import { Coins, X } from "lucide-react";
import { coinFormat } from "./coins";
import { playEffect } from "./gameSound";
import "./feedback.css";

type Settlement = {
	roundId: string;
	game?: string;
	status: string;
	stakeMinor: number;
	payoutMinor: number;
};
const presentedEvent = "eatbet:round-presented";
export function presentRound(round: Settlement) {
	document.dispatchEvent(new CustomEvent(presentedEvent, { detail: round }));
}

const motionPreference = "(prefers-reduced-motion: reduce)";

function subscribeToMotion(listener: () => void) {
	const query = window.matchMedia(motionPreference);
	query.addEventListener("change", listener);
	return () => query.removeEventListener("change", listener);
}

function CelebrationShower() {
	// The banner remains readable when motion is reduced. Avoid allocating a particle tree for it.
	const reduced = useSyncExternalStore(
		subscribeToMotion,
		() => window.matchMedia(motionPreference).matches,
		() => true,
	);
	if (reduced) return null;
	return (
		<div className="celebration-shower" aria-hidden="true">
			{Array.from({ length: 30 }, (_, i) => (
				<i
					className={
						i % 3 === 0 ? "falling-coin" : "falling-confetti"
					}
					key={i}
					style={
						{
							"--x": ((i * 37) % 100) + "%",
							"--dx": ((i * 47) % 125) - 62 + "px",
							"--delay": ((i * 17) % 370) + "ms",
							"--spin": (i % 2 ? 1 : -1) * (120 + i * 19) + "deg",
						} as CSSProperties
					}
				/>
			))}
		</div>
	);
}

// The receiving component has no wallet dependency. Effects consume a finished
// player action; opening an old proof or replaying a response cannot award coins.
export function RoundFeedback() {
	const [bigWin, setBigWin] = useState<Settlement | null>(null);
	useEffect(() => {
		const seen = new Set<string>();
		const click = (event: MouseEvent) => {
			if (
				event.isTrusted &&
				event.target instanceof Element &&
				event.target.closest("button:not(:disabled),a[href],summary")
			)
				playEffect("click");
		};
		const tick = () => playEffect("tick");
		const settled = (event: Event) => {
			const r = (event as CustomEvent<Settlement>).detail;
			if (
				!r?.roundId ||
				r.status === "active" ||
				!Number.isSafeInteger(r.stakeMinor) ||
				r.stakeMinor <= 0 ||
				!Number.isSafeInteger(r.payoutMinor) ||
				r.payoutMinor < 0 ||
				seen.has(r.roundId)
			)
				return;
			seen.add(r.roundId);
			if (seen.size > 256) seen.delete(seen.values().next().value!);
			playEffect(
				r.payoutMinor === 0 && r.game === "mines"
					? "explosion"
					: r.payoutMinor > r.stakeMinor
						? "win"
						: r.payoutMinor < r.stakeMinor
							? "lose"
							: "tick",
			);
			setBigWin(r.payoutMinor / r.stakeMinor >= 5 ? r : null);
		};
		document.addEventListener("click", click);
		document.addEventListener("eatbet:peg-contact", tick);
		document.addEventListener(presentedEvent, settled);
		return () => {
			document.removeEventListener("click", click);
			document.removeEventListener("eatbet:peg-contact", tick);
			document.removeEventListener(presentedEvent, settled);
		};
	}, []);
	useEffect(() => {
		if (!bigWin) return;
		const timer = window.setTimeout(() => setBigWin(null), 3000);
		return () => window.clearTimeout(timer);
	}, [bigWin]);
	if (!bigWin) return null;
	return (
		<aside
			className="game-celebration"
			key={bigWin.roundId}
			aria-label="Round celebration"
		>
			<CelebrationShower />
			<div className="win-banner">
				<Coins aria-hidden="true" />
				<div role="status">
					<strong>BIG WIN</strong>
					<span>
						{coinFormat.format(
							bigWin.payoutMinor / bigWin.stakeMinor,
						)}
						× · {coinFormat.format(bigWin.payoutMinor / 100)} play
						coins returned
					</span>
				</div>
				<button
					type="button"
					aria-label="Dismiss celebration"
					onClick={() => setBigWin(null)}
				>
					<X size={15} />
				</button>
			</div>
		</aside>
	);
}
