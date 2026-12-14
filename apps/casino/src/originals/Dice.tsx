import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Dice5, MoveHorizontal } from "lucide-react";
import {
	diceChance,
	type DiceDirection,
	type DiceRound,
} from "../../shared/arcade-math.mjs";
import { coinFormat } from "./coins";
import { RoundScreen, useArcadeGame } from "./RoundScreen";
import { presentRound } from "./RoundFeedback";
import "./dice-plinko.css";

export function Dice() {
	const model = useArcadeGame("dice");
	const round = model.round?.game === "dice" ? model.round : null;
	const [chosenDirection, setDirection] = useState<DiceDirection | null>(null);
	const [chosenTarget, setTarget] = useState<number | null>(null);
	const direction = chosenDirection ?? round?.settings.direction ?? "under";
	const target = chosenTarget ?? round?.settings.target ?? 51;
	const submitting = useRef(false);
	const [rolling, setRolling] = useState(false);
	const chance = diceChance(direction, target);
	const winningRange =
		direction === "under"
			? target === 2
				? "1"
				: `1–${target - 1}`
			: target === 99
				? "100"
				: `${target + 1}–100`;
	const displayed = round?.result?.roll;
	const disabled = rolling || model.busy;

	const art = useRef<HTMLImageElement>(null);
	const track = useRef<HTMLDivElement>(null);
	const marker = useRef<HTMLSpanElement>(null);
	const animation = useRef<Animation | undefined>(undefined);
	const mounted = useRef(false);
	const lastMarker = useRef(displayed ?? 50);
	const notified = useRef("");
	const [presentation, setPresentation] = useState<DiceRound | null>(null);

	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			animation.current?.cancel();
		};
	}, []);

	useLayoutEffect(() => {
		if (
			!presentation?.result ||
			rolling ||
			!marker.current ||
			!track.current ||
			presentation.roundId !== round?.roundId ||
			notified.current === presentation.roundId
		)
			return;
		notified.current = presentation.roundId;
		// Anchor the marker to the confirmed result first, then animate the distance from the
		// previous position. Resizing the track always leaves the final value in the right spot.
		const position = presentation.result.roll;
		if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
			const shift =
				((lastMarker.current - position) * track.current.clientWidth) / 100;
			marker.current.animate?.(
				[
					{
						transform: `translate(calc(-50% + ${shift}px), -12px) scale(.82)`,
						opacity: 0.25,
					},
					{ transform: "translate(-50%, -1px) scale(1.08)", offset: 0.76 },
					{ transform: "translate(-50%, 0) scale(1)", opacity: 1 },
				],
				{ duration: 370, easing: "cubic-bezier(.22,.75,.23,1)" },
			);
		}
		lastMarker.current = position;
		presentRound(presentation);
	}, [presentation, rolling, round?.roundId]);

	async function roll() {
		if (submitting.current || disabled || !model.validBet || !model.commitment)
			return;
		submitting.current = true;
		setRolling(true);
		lastMarker.current = displayed ?? 50;
		try {
			if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
				animation.current = art.current?.animate?.(
					[
						{ transform: "translate3d(0,0,0) rotate(0)", filter: "blur(0)" },
						{
							transform: "translate3d(-15%,-8%,0) rotate(-18deg)",
							filter: "blur(1.5px)",
							offset: 0.22,
						},
						{
							transform: "translate3d(10%,-22%,0) rotate(15deg)",
							filter: "blur(3.5px)",
							offset: 0.48,
						},
						{
							transform: "translate3d(-3%,2%,0) rotate(-7deg)",
							filter: "blur(.8px)",
							offset: 0.76,
						},
						{ transform: "translate3d(0,0,0) rotate(0)", filter: "blur(0)" },
					],
					{ duration: 480, easing: "cubic-bezier(.36,.1,.37,1)" },
				);
			}
			// Let the brief tumble and the server request run together. Show the committed
			// result when both finish so the rolling art never implies an invented number.
			const [next] = await Promise.all([
				model.roll(direction, target),
				animation.current?.finished.catch(() => {}),
			]);
			if (
				mounted.current &&
				next?.game === "dice" &&
				next.status !== "active" &&
				next.result
			)
				setPresentation(next);
		} finally {
			submitting.current = false;
			if (mounted.current) setRolling(false);
		}
	}
	const board = (
		<div
			className="dp-dice-board"
			data-outcome={!rolling && round ? round.status : undefined}
		>
			<div className="dp-surface-heading">
				<span>
					<Dice5 size={17} /> Dice table
				</span>
				<span>1–100</span>
			</div>
			<div className="dp-roll-stage">
				<div className="dp-dice-platform" aria-hidden="true" />
				<div className="dp-dice-display">
					<img
						ref={art}
						className="dp-dice-art"
						src="/originals/blue-hour/dice.webp"
						alt=""
						draggable={false}
						width="560"
						height="560"
					/>
					<div className="dp-roll-face">
						<span>
							{rolling
								? "Rolling"
								: displayed !== undefined
									? "Roll result"
									: "Ready to roll"}
						</span>
						<strong key={displayed} aria-hidden="true">
							{rolling ? (
								<span className="dp-roll-reel">
									08
									<br />
									61
									<br />
									39
									<br />
									92
									<br />
									47
									<br />
									08
								</span>
							) : (
								(displayed ?? "—")
							)}
						</strong>
					</div>
				</div>
			</div>
			<div className="dp-dice-track">
				<div className="dp-track-label">
					<span>Winning range</span>
					<b>{winningRange}</b>
				</div>
				<div
					ref={track}
					className="dp-track-bar"
					role="img"
					aria-label={`Winning rolls ${winningRange}, target ${target}`}
				>
					<div
						className={"dp-win-range dp-range-" + direction}
						style={{ width: chance * 100 + "%" }}
					/>
					<i
						className="dp-threshold"
						style={{
							left: (direction === "under" ? target - 1 : target) + "%",
						}}
					/>
					{displayed !== undefined && !rolling && (
						<span
							ref={marker}
							className="dp-roll-mark"
							title={"Last roll " + displayed}
							style={{
								left: displayed - 0.5 + "%",
							}}
						>
							{displayed}
						</span>
					)}
				</div>
				<div className="dp-axis">
					<span>1</span>
					<span>25</span>
					<span>50</span>
					<span>75</span>
					<span>100</span>
				</div>
			</div>
			<p className="dp-result-note" role="status">
				{rolling
					? "Rolling the dice…"
					: displayed !== undefined && round
						? `Rolled ${displayed} · ${round.status === "won" ? coinFormat.format(round.payoutMinor / 100) + " coins returned" : "No payout"}`
						: "Choose a target and roll over or under it."}
			</p>
		</div>
	);
	const options = (
		<>
			<div className="dp-options">
				<span className="dp-label">Prediction</span>
				<div className="dp-segments" role="group" aria-label="Prediction">
					{(["under", "over"] as const).map((value) => (
						<button
							type="button"
							disabled={disabled}
							key={value}
							aria-pressed={direction === value}
							onClick={() => setDirection(value)}
						>
							Roll {value}
						</button>
					))}
				</div>
				<label className="dp-target-head" htmlFor="dice-target">
					<span>Target</span>
					<output>{target}</output>
				</label>
				<input
					id="dice-target"
					className="dp-target"
					type="range"
					min={2}
					max={99}
					step={1}
					value={target}
					disabled={disabled}
					onChange={(e) => setTarget(Number(e.currentTarget.value))}
				/>
				<div className="dp-range-description">
					<MoveHorizontal size={13} /> A roll of {target} loses.
				</div>
			</div>
			<div className="dp-stats">
				<div>
					<small>Win chance</small>
					<b>{Math.round(chance * 100)}%</b>
				</div>
				<div>
					<small>Win multiplier</small>
					<b>
						{(1 / chance).toLocaleString("en-US", {
							maximumFractionDigits: 3,
						})}
						×
					</b>
				</div>
			</div>
		</>
	);
	const action = (
		<button
			type="button"
			className="round-bet-button dp-action"
			disabled={disabled || !model.validBet || !model.commitment}
			onClick={() => void roll()}
		>
			<Dice5 size={17} />
			{rolling ? "Rolling…" : "Roll dice"}
		</button>
	);
	return (
		<RoundScreen
			game="dice"
			model={model}
			board={board}
			options={options}
			action={action}
			locked={rolling}
		/>
	);
}

export default Dice;
