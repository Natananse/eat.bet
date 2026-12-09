import { useRef, useState } from "react";
import { Dice5, MoveHorizontal } from "lucide-react";
import { diceChance, type DiceDirection } from "../../shared/arcade-math.mjs";
import { coinFormat } from "./coins";
import { RoundScreen, useArcadeGame } from "./RoundScreen";
import "./dice-plinko.css";

export function Dice() {
	const model = useArcadeGame("dice");
	const round = model.round?.game === "dice" ? model.round : null;
	const [direction, setDirection] = useState<DiceDirection>(
		round?.settings.direction ?? "under",
	);
	const [target, setTarget] = useState(round?.settings.target ?? 51);
	const submitting = useRef(false);
	const [rolling, setRolling] = useState(false);
	const chance = diceChance(direction, target);
	const winningRange =
		direction === "under" ? `1–${target - 1}` : `${target + 1}–100`;
	const displayed = round?.result?.roll;
	const disabled = rolling || model.busy;

	async function roll() {
		if (
			submitting.current ||
			disabled ||
			!model.validBet ||
			!model.commitment
		)
			return;
		submitting.current = true;
		setRolling(true);
		try {
			await model.roll(direction, target);
		} finally {
			submitting.current = false;
			setRolling(false);
		}
	}
	const board = (
		<div className="dp-dice-board">
			<div className="dp-surface-heading">
				<span>
					<Dice5 size={17} /> Dice table
				</span>
				<span>1–100</span>
			</div>
			<div className="dp-roll-stage">
				<div className="dp-dice-orbit" aria-hidden="true" />
				<div
					className={
						"dp-roll-face" + (rolling ? " dp-is-rolling" : "")
					}
					key={round?.roundId || "initial"}
				>
					<span>
						{rolling
							? "Rolling"
							: displayed
								? "Roll result"
								: "Ready to roll"}
					</span>
					<strong aria-live="off">
						{rolling || !displayed ? "—" : displayed}
					</strong>
					<Dice5 size={19} aria-hidden="true" />
				</div>
			</div>
			<div className="dp-dice-track">
				<div className="dp-track-label">
					<span>Winning range</span>
					<b>{winningRange}</b>
				</div>
				<div
					className="dp-track-bar"
					role="img"
					aria-label={`Winning rolls ${winningRange}; target ${target}`}
				>
					<div
						className={"dp-win-range dp-range-" + direction}
						style={{ width: chance * 100 + "%" }}
					/>
					<i
						className="dp-threshold"
						style={{
							left:
								(direction === "under" ? target - 1 : target) +
								"%",
						}}
					/>
					{displayed !== undefined && !rolling && (
						<span
							className="dp-roll-mark"
							title={"Last roll " + displayed}
							style={{ left: displayed - 0.5 + "%" }}
						/>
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
					: displayed && round
						? `Rolled ${displayed} · ${round.status === "won" ? coinFormat.format(round.payoutMinor / 100) + " coins returned" : "No payout"}`
						: "Choose a target and roll over or under it."}
			</p>
		</div>
	);
	const options = (
		<>
			<div className="dp-options">
				<span className="dp-label">Prediction</span>
				<div
					className="dp-segments"
					role="group"
					aria-label="Prediction"
				>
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
