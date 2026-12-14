import { useEffect, useId, useRef, useState } from "react";
import { CircleDot, GitFork } from "lucide-react";
import {
	PLINKO_ROWS,
	plinkoMultipliers,
	type PlinkoRisk,
	type PlinkoRound,
} from "../../shared/arcade-math.mjs";
import { coinFormat } from "./coins";
import { RoundScreen, useArcadeGame } from "./RoundScreen";
import { presentRound } from "./RoundFeedback";
import "./dice-plinko.css";

const risks: readonly PlinkoRisk[] = ["low", "medium", "high"];
// Board coordinates scale with the SVG. Its nine equal-width columns align with the payout bins.
const width = 900;
const height = 440;
const ballRadius = 10;
const pegRadius = 5;
const rowY = (row: number) => 45 + row * 48;
const pegX = (row: number, column: number) => (4.5 - row / 2 + column) * 100;
const pegs = Array.from({ length: PLINKO_ROWS }, (_, row) =>
	Array.from({ length: row + 1 }, (_, column) => ({
		row,
		column,
		x: pegX(row, column),
		y: rowY(row),
	})),
).flat();
const release = { x: width / 2, y: ballRadius };
const landingY = height - ballRadius;
const approachMs = 145;
const hopMs = 150;

function trace(path: readonly number[]) {
	let column = 0;
	const contacts = path.map((turn, row) => {
		const peg = {
			row,
			column,
			x: pegX(row, column),
			y: rowY(row) - pegRadius - ballRadius,
		};
		column += turn;
		return peg;
	});
	const route = [
		release,
		...contacts,
		{ x: pegX(path.length, column), y: landingY },
	];
	const duration = approachMs + path.length * hopMs;
	// Sample each confirmed hop once. The browser animates the ball and the trailing
	// dash from the same points and offsets, including the exact contact at each row.
	const points = [{ ...release, time: 0, length: 0 }];
	for (let i = 1; i < route.length; i++) {
		const from = route[i - 1],
			to = route[i];
		for (let step = 1; step <= 8; step++) {
			const u = step / 8;
			const x = from.x + (to.x - from.x) * u;
			const y =
				i === 1
					? from.y + (to.y - from.y) * u * u
					: from.y + (to.y - from.y) * u - 82 * u * (1 - u);
			const time = i === 1 ? approachMs * u : approachMs + (i - 2 + u) * hopMs;
			const prev = points[points.length - 1];
			points.push({
				x,
				y,
				time,
				length: prev.length + Math.hypot(x - prev.x, y - prev.y),
			});
		}
	}
	return { contacts, duration, points };
}

export function Plinko() {
	const model = useArcadeGame("plinko");
	const round = model.round?.game === "plinko" ? model.round : null;
	const [selectedRisk, setRisk] = useState<PlinkoRisk | null>(null);
	const risk = selectedRisk ?? round?.settings.risk ?? "medium";
	const [flight, setFlight] = useState<PlinkoRound | null>(null);
	const [presentation, setPresentation] = useState<PlinkoRound | null>(null);
	const [waiting, setWaiting] = useState(false);
	const submitting = useRef(false);
	const mounted = useRef(false);
	const notified = useRef("");
	const boardSvg = useRef<SVGSVGElement>(null);
	const ball = useRef<SVGGElement>(null);
	const tail = useRef<SVGPathElement>(null);
	const stroke = useRef<SVGGElement>(null);
	const trailId = useId();
	const displayed = round?.settings.risk === risk ? round : null;
	const result = displayed?.result;
	const disabled = model.busy || waiting || Boolean(flight);
	const table = plinkoMultipliers(risk);

	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	useEffect(() => {
		if (
			!flight?.result ||
			!ball.current ||
			!tail.current ||
			!stroke.current ||
			!boardSvg.current
		)
			return;
		const orb = ball.current,
			trail = tail.current,
			ribbon = stroke.current,
			svg = boardSvg.current;
		const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
		const finish = () => {
			setPresentation(flight);
			setFlight(null);
		};
		if (motion.matches || typeof orb.animate !== "function") {
			finish();
			return;
		}
		const { contacts, duration, points } = trace(flight.result.path);
		const timing: KeyframeAnimationOptions = {
			duration,
			fill: "both",
			easing: "linear",
		};
		const ballMotion = orb.animate(
			points.map((p) => ({
				offset: p.time / duration,
				transform: `translate(${p.x}px, ${p.y}px)`,
			})),
			timing,
		);
		const trailLength = 64;
		trail.setAttribute(
			"d",
			"M" + points.map((p) => p.x + " " + p.y).join(" L"),
		);
		ribbon.setAttribute(
			"stroke-dasharray",
			trailLength + " " + (points[points.length - 1].length + trailLength),
		);
		const sweep = ribbon.animate(
			points.map((p) => ({
				offset: p.time / duration,
				strokeDashoffset: String(trailLength - p.length),
			})),
			timing,
		);
		const start = performance.now();
		const struck: Element[] = [];
		const cues = contacts.map((peg, row) => {
			const delay = approachMs + row * hopMs;
			return window.setTimeout(() => {
				// A backgrounded tab can resume several hops later. Skip expired sound and light cues.
				if (document.hidden || performance.now() - start - delay >= hopMs)
					return;
				const node = svg.querySelector(`[data-peg="${peg.row}-${peg.column}"]`);
				if (node) {
					node.classList.add("dp-hit");
					struck.push(node);
				}
				document.dispatchEvent(new Event("eatbet:peg-contact"));
			}, delay);
		});
		const changed = () => {
			if (motion.matches) finish();
		};
		motion.addEventListener("change", changed);
		ballMotion.onfinish = finish;
		return () => {
			ballMotion.onfinish = null;
			ballMotion.cancel();
			sweep.cancel();
			for (const cue of cues) window.clearTimeout(cue);
			for (const peg of struck) peg.classList.remove("dp-hit");
			trail.removeAttribute("d");
			motion.removeEventListener("change", changed);
		};
	}, [flight]);

	useEffect(() => {
		if (
			presentation &&
			!waiting &&
			!flight &&
			presentation.roundId === displayed?.roundId &&
			notified.current !== presentation.roundId
		) {
			notified.current = presentation.roundId;
			presentRound(presentation);
		}
	}, [presentation, displayed?.roundId, waiting, flight]);
	async function drop() {
		if (submitting.current || disabled || !model.validBet || !model.commitment)
			return;
		submitting.current = true;
		setWaiting(true);
		try {
			const next = await model.drop(risk);
			if (mounted.current && next?.game === "plinko" && next.result)
				setFlight(next);
		} finally {
			if (mounted.current) setWaiting(false);
			submitting.current = false;
		}
	}
	const landing = result && !flight && !waiting ? result.bin : null;
	const board = (
		<div
			className="dp-plinko-board"
			data-profit={
				landing !== null &&
				displayed &&
				displayed.payoutMinor > displayed.stakeMinor
					? "true"
					: undefined
			}
		>
			<div className="dp-surface-heading">
				<span>
					<GitFork size={16} /> Pegboard
				</span>
				<span>{PLINKO_ROWS} rows</span>
			</div>
			<div className="dp-plinko-stage">
				<svg
					ref={boardSvg}
					className="dp-peg-area"
					viewBox={`0 0 ${width} ${height}`}
					role="img"
					aria-label={
						landing === null
							? "Eight-row Plinko board with nine payout bins"
							: `Ball landed in bin ${landing + 1} of nine`
					}
				>
					<path
						className="dp-guides"
						d="M 442 24 L 34 431 M 458 24 L 866 431"
					/>
					{pegs.map((p) => (
						<g
							className="dp-peg"
							key={p.row + "-" + p.column}
							data-peg={p.row + "-" + p.column}
							transform={`translate(${p.x} ${p.y})`}
						>
							<circle className="dp-impact-ring" r="7" />
							<circle className="dp-peg-body" r={pegRadius} />
							<circle className="dp-peg-light" cx="-1" cy="-1.3" r="1.5" />
						</g>
					))}
					<defs>
						<path ref={tail} id={trailId} />
					</defs>
					<g ref={stroke}>
						<use href={"#" + trailId} className="dp-trail" />
						<use href={"#" + trailId} className="dp-trail-core" />
					</g>
					<g
						ref={ball}
						className="dp-orb"
						transform={`translate(${landing !== null ? pegX(PLINKO_ROWS, landing) : release.x} ${landing !== null ? landingY : release.y})`}
					>
						<circle className="dp-orb-halo" r={ballRadius + 4} />
						<circle className="dp-orb-body" r={ballRadius} />
						<circle className="dp-orb-light" cx="-3" cy="-3" r="3" />
					</g>
				</svg>
				<div className="dp-bins" aria-label="Payout bins">
					{table.map((multiplier, index) => (
						<div
							key={index}
							data-presented={
								landing === index &&
								presentation?.roundId === displayed?.roundId
									? "true"
									: undefined
							}
							data-bin={index}
							data-distance={Math.abs(index - 4)}
							className={landing === index ? "dp-winning-bin" : undefined}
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
				<div className="dp-segments" role="group" aria-label="Risk level">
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
