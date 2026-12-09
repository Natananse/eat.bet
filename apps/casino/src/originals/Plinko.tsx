import { useEffect, useRef, useState } from "react";
import { CircleDot, GitFork } from "lucide-react";
import {
	PLINKO_ROWS,
	plinkoMultipliers,
	type PlinkoRisk,
	type PlinkoRound,
} from "../../shared/arcade-math.mjs";
import { coinFormat } from "./coins";
import { RoundScreen, useArcadeGame } from "./RoundScreen";
import "./dice-plinko.css";

const risks: readonly PlinkoRisk[] = ["low", "medium", "high"];
const rowY = (row: number) => 12 + row * 9.1;
const pegX = (row: number, column: number) =>
	((4.5 - row / 2 + column) * 100) / 9;
const pegs = Array.from({ length: PLINKO_ROWS }, (_, row) =>
	Array.from({ length: row + 1 }, (_, column) => ({
		row,
		column,
		x: pegX(row, column),
		y: rowY(row),
	})),
).flat();

function keyframes(path: readonly number[]): Keyframe[] {
	const frames: Keyframe[] = [{ left: "50%", top: "1%" }];
	let column = 0;
	for (let row = 0; row < path.length; row++) {
		const x = pegX(row, column),
			y = rowY(row);
		frames.push({ left: x + "%", top: y - 1.5 + "%" });
		column += path[row];
		const next = pegX(row + 1, column);
		frames.push({ left: (x + next) / 2 + "%", top: y - 3 + "%" });
	}
	frames.push({ left: pegX(PLINKO_ROWS, column) + "%", top: "94%" });
	return frames;
}

export function Plinko() {
	const model = useArcadeGame("plinko");
	const round = model.round?.game === "plinko" ? model.round : null;
	const [risk, setRisk] = useState<PlinkoRisk>(
		round?.settings.risk ?? "medium",
	);
	const [flight, setFlight] = useState<PlinkoRound | null>(null);
	const [waiting, setWaiting] = useState(false);
	const submitting = useRef(false);
	const ball = useRef<HTMLSpanElement>(null);
	const displayed = round?.settings.risk === risk ? round : null;
	const result = displayed?.result;
	const disabled = model.busy || waiting || Boolean(flight);
	const table = plinkoMultipliers(risk);

	useEffect(() => {
		if (!flight?.result || !ball.current) return;
		if (
			window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
			typeof ball.current.animate !== "function"
		) {
			setFlight(null);
			return;
		}
		const animation = ball.current.animate(keyframes(flight.result.path), {
			duration: 1300,
			easing: "linear",
			fill: "both",
		});
		animation.onfinish = () => setFlight(null);
		return () => {
			animation.onfinish = null;
			animation.cancel();
		};
	}, [flight]);

	async function drop() {
		if (
			submitting.current ||
			disabled ||
			!model.validBet ||
			!model.commitment
		)
			return;
		submitting.current = true;
		setWaiting(true);
		try {
			const next = await model.drop(risk);
			if (next?.game === "plinko" && next.result) setFlight(next);
		} finally {
			setWaiting(false);
			submitting.current = false;
		}
	}
	const landing = result && !flight && !waiting ? result.bin : null;
	const board = (
		<div className="dp-plinko-board">
			<div className="dp-surface-heading">
				<span>
					<GitFork size={16} /> Pegboard
				</span>
				<span>{PLINKO_ROWS} rows</span>
			</div>
			<div className="dp-plinko-stage">
				<div
					className="dp-peg-area"
					role="img"
					aria-label={
						landing === null
							? "Eight-row Plinko board with nine payout bins"
							: `Ball landed in bin ${landing + 1} of nine`
					}
				>
					<div className="dp-chute" aria-hidden="true" />
					{pegs.map((p) => (
						<i
							className="dp-peg"
							key={p.row + "-" + p.column}
							style={{ left: p.x + "%", top: p.y + "%" }}
						/>
					))}
					<span
						ref={ball}
						className={
							"dp-ball" + (landing !== null ? " dp-landed" : "")
						}
						style={{
							left:
								landing !== null
									? pegX(PLINKO_ROWS, landing) + "%"
									: "50%",
							top: landing !== null ? "94%" : "1%",
						}}
					/>
				</div>
				<div className="dp-bins" aria-label="Payout bins">
					{table.map((multiplier, index) => (
						<div
							key={index}
							data-bin={index}
							data-distance={Math.abs(index - 4)}
							className={
								landing === index ? "dp-winning-bin" : undefined
							}
							title={`Bin ${index + 1}: ${multiplier}×`}
						>
							<span>{multiplier}×</span>
						</div>
					))}
				</div>
			</div>
			<p className="dp-result-note" role="status">
				{waiting || flight
					? "Ball dropping…"
					: result && displayed
						? `Bin ${result.bin + 1} · ${displayed.multiplier}× · ${coinFormat.format(displayed.payoutMinor / 100)} coins returned`
						: "Drop a ball to land in a payout bin."}
			</p>
		</div>
	);
	const options = (
		<>
			<div className="dp-options">
				<span className="dp-label">Risk level</span>
				<div
					className="dp-segments"
					role="group"
					aria-label="Risk level"
				>
					{risks.map((value) => (
						<button
							type="button"
							key={value}
							disabled={disabled}
							aria-pressed={value === risk}
							onClick={() => setRisk(value)}
						>
							{value[0].toUpperCase() + value.slice(1)}
						</button>
					))}
				</div>
			</div>
			<div className="dp-stats">
				<div>
					<small>Lowest return</small>
					<b>{Math.min(...table)}×</b>
				</div>
				<div>
					<small>Highest return</small>
					<b>{Math.max(...table)}×</b>
				</div>
			</div>
		</>
	);
	const action = (
		<button
			type="button"
			className="round-bet-button dp-action"
			disabled={disabled || !model.validBet || !model.commitment}
			onClick={() => void drop()}
		>
			<CircleDot size={17} />
			{waiting || flight ? "Dropping…" : "Drop ball"}
		</button>
	);
	return (
		<RoundScreen
			game="plinko"
			model={model}
			board={board}
			options={options}
			action={action}
			locked={waiting || Boolean(flight)}
		/>
	);
}

export default Plinko;
