import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, Check, Clock3, Rocket } from "lucide-react";
import { crashMultiplierAt } from "../../shared/arcade-math.mjs";
import { RoundScreen, useArcadeGame } from "./RoundScreen";
import { coinFormat } from "./coins";
import "./crash.css";

type FlightPhase = "ready" | "live" | "crashed" | "cashed";
type Flight = {
	phase: FlightPhase;
	elapsedMs: number;
	multiplier: number;
	observedAt: number | null;
};

const precise = new Intl.NumberFormat("en-US", {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2,
});
const axisNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const formatMultiplier = (value: number) => precise.format(value) + "×";

// Canvas drawing commands need resolved colours rather than CSS var() references.
function chartColours(canvas: HTMLCanvasElement) {
	const css = getComputedStyle(canvas);
	const token = (name: string) => css.getPropertyValue("--" + name).trim();
	return {
		accent: token("accent"),
		light: token("accent-light"),
		deep: token("accent-deep"),
		surface: token("surface"),
		line: token("line"),
		muted: token("muted"),
		danger: token("danger"),
		success: token("success"),
		mono: token("font-mono"),
	};
}
type ChartColours = ReturnType<typeof chartColours>;

function rocket(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	angle: number,
	scale: number,
	live: boolean,
	colours: ChartColours,
) {
	ctx.save();
	ctx.translate(x, y);
	ctx.rotate(angle);
	ctx.scale(scale, scale);
	function shape(points: number[][], fill: string) {
		ctx.beginPath();
		points.forEach(([px, py], i) =>
			i ? ctx.lineTo(px, py) : ctx.moveTo(px, py),
		);
		ctx.closePath();
		ctx.fillStyle = fill;
		ctx.fill();
	}
	if (live) {
		shape(
			[
				[-12, -3.7],
				[-21, -3],
				[-41, 0],
				[-22, 3],
				[-12, 4],
			],
			colours.accent,
		);
		shape(
			[
				[-12, -2],
				[-32, 0],
				[-12, 2.5],
			],
			colours.light,
		);
	}
	shape(
		[
			[1, -5],
			[-7, -11],
			[-17, -10],
			[-11, -4],
		],
		colours.deep,
	);
	shape(
		[
			[1, 5],
			[-8, 12],
			[-18, 11],
			[-10, 3],
		],
		colours.accent,
	);
	shape(
		[
			[-13, -5],
			[-3, -8],
			[7, -6],
			[16, -2],
			[20, 0],
			[13, 3],
			[4, 6],
			[-9, 6],
			[-13, 3],
		],
		colours.deep,
	);
	shape(
		[
			[-12, -4],
			[-3, -8],
			[7, -6],
			[20, 0],
			[4, 1],
			[-10, 2],
		],
		colours.accent,
	);
	shape(
		[
			[0, -4],
			[4, -5],
			[10, -2],
			[12, 0],
			[4, 0],
		],
		colours.surface,
	);
	shape(
		[
			[1, -4],
			[4, -5],
			[8, -3],
			[4, -3],
		],
		colours.light,
	);
	shape(
		[
			[-13, -4],
			[-10, -5],
			[-9, 5],
			[-13, 4],
		],
		colours.line,
	);
	ctx.restore();
}

function axisStep(minimum: number) {
	const power = 10 ** Math.floor(Math.log10(minimum));
	return ([1, 2, 2.5, 5, 10].find((n) => n * power >= minimum) ?? 10) * power;
}

function drawFlight(
	ctx: CanvasRenderingContext2D,
	width: number,
	height: number,
	phase: FlightPhase,
	elapsedMs: number,
	multiplier: number,
	colours: ChartColours,
) {
	const mobile = width < 430;
	const left = mobile ? 39 : 49;
	const right = width - (mobile ? 17 : 25);
	const top = mobile ? 88 : 102;
	const bottom = height - 30;
	const maxTime = Math.max(4, (elapsedMs / 1000) * 1.2);
	const timeStep = axisStep(maxTime / 4);
	const maxDelta = Math.max(0.8, (multiplier - 1) * 1.15);
	const valueStep = axisStep(maxDelta / 4);
	const x = (sec: number) => left + ((right - left) * sec) / maxTime;
	const y = (multiple: number) =>
		bottom - ((bottom - top) * (multiple - 1)) / maxDelta;
	ctx.clearRect(0, 0, width, height);
	ctx.font = "10px " + colours.mono;
	ctx.lineWidth = 1;
	ctx.fillStyle = colours.muted;
	ctx.textAlign = "right";
	for (let i = 0; i * valueStep <= maxDelta + 0.0001; i++) {
		const multiple = 1 + i * valueStep;
		const rowY = y(multiple);
		ctx.strokeStyle = colours.line;
		ctx.setLineDash(i === 0 ? [] : [2, 5]);
		ctx.beginPath();
		ctx.moveTo(left, rowY);
		ctx.lineTo(right, rowY);
		ctx.stroke();
		ctx.fillText(axisNumber.format(multiple) + "×", left - 7, rowY + 3);
	}
	ctx.textAlign = "center";
	for (let i = 0; i * timeStep <= maxTime + 0.0001; i++) {
		const seconds = i * timeStep,
			colX = x(seconds);
		ctx.strokeStyle = colours.line;
		ctx.setLineDash(i === 0 ? [] : [2, 5]);
		ctx.beginPath();
		ctx.moveTo(colX, top - 6);
		ctx.lineTo(colX, bottom);
		ctx.stroke();
		ctx.fillText(axisNumber.format(seconds) + "s", colX, bottom + 17);
	}
	ctx.setLineDash([]);
	const flightSeconds = elapsedMs / 1000;
	const endX = x(flightSeconds),
		endY = y(multiplier);
	const curve = new Path2D();
	curve.moveTo(left, bottom);
	for (let i = 1; i <= 80; i++) {
		const p = i / 80;
		curve.lineTo(x(flightSeconds * p), y(multiplier ** p));
	}
	const fill = new Path2D(curve);
	fill.lineTo(endX, bottom);
	fill.closePath();
	const glow = ctx.createLinearGradient(0, top, 0, bottom);
	const trace =
		phase === "cashed"
			? colours.success
			: phase === "crashed"
				? colours.danger
				: colours.accent;
	glow.addColorStop(0, trace);
	glow.addColorStop(1, "transparent");
	ctx.globalAlpha = 0.22;
	ctx.fillStyle = glow;
	ctx.fill(fill);
	ctx.globalAlpha = 1;
	ctx.strokeStyle = trace;
	ctx.lineWidth = mobile ? 2.8 : 3.4;
	ctx.lineCap = "round";
	ctx.shadowColor = trace;
	ctx.shadowBlur = 8;
	ctx.stroke(curve);
	ctx.shadowBlur = 0;
	const slope =
		(((bottom - top) / maxDelta) *
			multiplier *
			Math.log(Math.max(1, multiplier))) /
		Math.max(1, endX - left);
	if (phase === "crashed") {
		ctx.save();
		ctx.translate(endX, endY);
		ctx.strokeStyle = colours.danger;
		ctx.lineWidth = 2.3;
		for (let i = 0; i < 8; i++) {
			const a = (i * Math.PI) / 4;
			ctx.beginPath();
			ctx.moveTo(Math.cos(a) * 7, Math.sin(a) * 7);
			ctx.lineTo(
				Math.cos(a) * (i % 2 ? 10 : 13),
				Math.sin(a) * (i % 2 ? 10 : 13),
			);
			ctx.stroke();
		}
		ctx.fillStyle = colours.light;
		ctx.beginPath();
		ctx.arc(0, 0, 4, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
	} else if (phase === "ready") {
		ctx.fillStyle = colours.accent;
		ctx.beginPath();
		ctx.arc(left, bottom, 3, 0, 2 * Math.PI);
		ctx.fill();
	} else {
		rocket(
			ctx,
			endX,
			endY,
			-Math.atan(slope),
			mobile ? 0.84 : 1.04,
			phase === "live",
			colours,
		);
	}
}

function FlightChart({
	flight,
	atTime,
}: {
	flight: Flight;
	atTime: (elapsedMs: number) => number;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const amount = useRef<HTMLSpanElement>(null);
	const duration = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		const surface = canvas.current;
		if (!surface) return;
		const context = surface.getContext("2d");
		const colours = chartColours(surface);
		const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
		let frame = 0;
		let w = 0,
			h = 0,
			ratio = 1;
		let renderedAmount = "",
			renderedDuration = "";
		let suspended = false;
		function stop() {
			window.cancelAnimationFrame(frame);
		}
		function paint() {
			stop();
			if (document.hidden) {
				suspended = true;
				return;
			}
			const live = flight.phase === "live";
			const age =
				flight.observedAt === null
					? 0
					: Math.max(0, performance.now() - flight.observedAt);
			const animate =
				live &&
				!motion.matches &&
				!suspended &&
				flight.observedAt !== null;
			const elapsed =
				flight.elapsedMs + (animate ? Math.min(age, 900) : 0);
			const value = live
				? Math.max(flight.multiplier, atTime(elapsed))
				: flight.multiplier;
			const number = formatMultiplier(value);
			const seconds = (elapsed / 1000).toFixed(1) + "s";
			if (amount.current && number !== renderedAmount) {
				amount.current.textContent = number;
				renderedAmount = number;
			}
			if (duration.current && seconds !== renderedDuration) {
				duration.current.textContent = seconds;
				renderedDuration = seconds;
			}
			if (context && w && h) {
				context.setTransform(ratio, 0, 0, ratio, 0, 0);
				drawFlight(
					context,
					w,
					h,
					flight.phase,
					elapsed,
					value,
					colours,
				);
			}
			if (animate && age < 900)
				frame = window.requestAnimationFrame(paint);
		}
		function measure() {
			if (!surface) return;
			const rect = surface.getBoundingClientRect();
			w = rect.width;
			h = rect.height;
			ratio = Math.min(window.devicePixelRatio || 1, 2);
			surface.width = Math.round(w * ratio);
			surface.height = Math.round(h * ratio);
			paint();
		}
		const observer = new ResizeObserver(measure);
		observer.observe(surface);
		document.addEventListener("visibilitychange", paint);
		motion.addEventListener("change", paint);
		measure();
		return () => {
			observer.disconnect();
			stop();
			document.removeEventListener("visibilitychange", paint);
			motion.removeEventListener("change", paint);
		};
	}, [flight, atTime]);
	const labels = {
		ready: "Ready to launch",
		live: "In flight",
		crashed: "Crashed",
		cashed: "Cashed out",
	};
	return (
		<div className={"crash-instrument crash-" + flight.phase}>
			<div className="crash-instrument-head">
				<span>
					<Activity size={15} /> Flight path
				</span>
				<span>
					<Clock3 size={13} />
					<span ref={duration}>
						{(flight.elapsedMs / 1000).toFixed(1)}s
					</span>
				</span>
			</div>
			<div className="crash-plot">
				<div className="crash-reading">
					<span aria-live="polite">
						<i />
						{labels[flight.phase]}
					</span>
					<strong>
						<span ref={amount} aria-live="off">
							{formatMultiplier(flight.multiplier)}
						</span>
					</strong>
				</div>
				<canvas
					ref={canvas}
					aria-label="Flight multiplier over elapsed time"
					role="img"
				>
					The flight multiplier and elapsed time appear above the
					chart.
				</canvas>
			</div>
		</div>
	);
}

export function Crash() {
	const model = useArcadeGame("crash");
	const round = model.round?.game === "crash" ? model.round : null;
	const activeId = model.activeRound?.roundId;
	const refresh = useRef(model.refreshCrash);
	const [interrupted, setInterrupted] = useState(false);
	useEffect(() => {
		refresh.current = model.refreshCrash;
	}, [model.refreshCrash]);
	useEffect(() => {
		let cancelled = false,
			fetching = false;
		let timeout = 0,
			failures = 0;
		setInterrupted(false);
		if (!activeId) return;
		async function poll() {
			window.clearTimeout(timeout);
			if (cancelled || document.hidden || fetching) return;
			fetching = true;
			try {
				const result = await refresh.current();
				if (cancelled) return;
				failures = result ? 0 : failures + 1;
				setInterrupted(failures > 0);
				if (result && result.status !== "active") return;
			} catch {
				if (cancelled) return;
				failures++;
				setInterrupted(true);
			} finally {
				fetching = false;
			}
			if (!cancelled && !document.hidden)
				timeout = window.setTimeout(
					poll,
					Math.min(3000, 425 * (1 + failures)),
				);
		}
		void poll();
		document.addEventListener("visibilitychange", poll);
		window.addEventListener("online", poll);
		return () => {
			cancelled = true;
			window.clearTimeout(timeout);
			document.removeEventListener("visibilitychange", poll);
			window.removeEventListener("online", poll);
		};
	}, [activeId]);
	const id = round?.roundId;
	const status = round?.status;
	const started = round?.startedAt;
	const observed = round?.serverNow;
	const settled = round?.settledAt;
	const multiplier = round?.multiplier ?? 1;
	const received = model.receivedAt;
	const flight: Flight = useMemo(() => {
		const age = Math.max(0, Date.now() - received);
		return {
			phase:
				status === "won"
					? "cashed"
					: status === "lost"
						? "crashed"
						: status === "active"
							? "live"
							: "ready",
			elapsedMs:
				started === undefined
					? 0
					: Math.max(
							0,
							((status === "active"
								? observed
								: (settled ?? observed)) ?? started) - started,
						),
			multiplier,
			observedAt: received && age < 1000 ? performance.now() - age : null,
		};
	}, [id, status, started, observed, settled, multiplier, received]);
	const note =
		interrupted && activeId
			? "Connection interrupted. Checking the flight…"
			: status === "won" && round
				? `Cashed out at ${formatMultiplier(round.multiplier)} for ${coinFormat.format(round.payoutMinor / 100)} coins.`
				: status === "lost"
					? `Flight ended at ${formatMultiplier(multiplier)}. This round paid 0 coins.`
					: status === "active"
						? "Cash out before the flight crashes."
						: "Set your bet to start a flight.";
	const board = (
		<div className="crash-board">
			<FlightChart flight={flight} atTime={crashMultiplierAt} />
			<div className="crash-board-note" role="status">
				{status === "won" ? <Check size={16} /> : <Rocket size={16} />}
				<span>{note}</span>
			</div>
		</div>
	);
	const action = activeId ? (
		<button
			type="button"
			className="round-bet-button"
			disabled={model.busy || Boolean(model.pending)}
			onClick={() => void model.cashOut()}
		>
			Cash out
		</button>
	) : (
		<button
			type="button"
			className="round-bet-button"
			disabled={model.busy || !model.validBet || !model.commitment}
			onClick={() => void model.startCrash()}
		>
			Start flight
		</button>
	);
	return (
		<RoundScreen game="crash" model={model} board={board} action={action} />
	);
}

export default Crash;
