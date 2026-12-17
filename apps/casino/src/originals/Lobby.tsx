import { useLayoutEffect, useRef, type MouseEvent } from "react";
import {
	ArrowRight,
	Clock3,
	Coins,
	Gamepad2,
	Gem,
	Heart,
	History,
	Layers3,
	LockKeyhole,
	Play,
	RotateCcw,
} from "lucide-react";
import { coinFormat } from "./coins";
import { GameTile } from "./GameTile";
import { games, type GameDefinition } from "./games";
import type { LobbySession } from "./lobbySession";

export function AnimatedBalance({
	amount,
	fallback,
}: {
	amount: number | null;
	fallback: string;
}) {
	// Animate the visible number from its last painted value. The wallet and the button’s
	// accessible name can publish the confirmed balance immediately, even mid-animation.
	const label = useRef<HTMLElement>(null);
	const current = useRef<number | null>(null);
	useLayoutEffect(() => {
		const node = label.current;
		if (!node) return;
		if (amount === null) {
			node.textContent = fallback + " ";
			current.current = null;
			return;
		}
		const from = current.current;
		const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
		if (from === null || from === amount || motion.matches) {
			current.current = amount;
			node.textContent = coinFormat.format(amount) + " ";
			return;
		}
		const started = performance.now();
		let frame = 0;
		function draw() {
			if (!node || amount === null || from === null) return;
			const p = motion.matches
				? 1
				: Math.min(1, (performance.now() - started) / 420);
			const value =
				p === 1
					? amount
					: Math.round(
							(from + (amount - from) * (1 - (1 - p) ** 3)) * 100,
						) / 100;
			current.current = value;
			node.textContent = coinFormat.format(value) + " ";
			if (p < 1) frame = requestAnimationFrame(draw);
		}
		frame = requestAnimationFrame(draw);
		return () => cancelAnimationFrame(frame);
	}, [amount, fallback]);
	return <strong ref={label} className="premium-balance-number" />;
}

export function SessionFigures({
	session,
	ready,
}: {
	session: LobbySession;
	ready: boolean;
}) {
	const net = session.net;
	return (
		<dl className="ps-figures">
			<div>
				<dt>Rounds played</dt>
				<dd>{ready ? coinFormat.format(session.rounds) : "—"}</dd>
			</div>
			<div>
				<dt>Net result</dt>
				<dd
					className={
						ready && net > 0
							? "ps-positive"
							: ready && net < 0
								? "ps-negative"
								: ""
					}
				>
					{ready
						? (net > 0 ? "+" : "") + coinFormat.format(net)
						: "—"}
					<span> coins</span>
				</dd>
			</div>
			<div>
				<dt>Session time</dt>
				<dd>{session.time}</dd>
			</div>
		</dl>
	);
}

type LobbyProps = {
	favouritesOnly: boolean;
	favourites: string[];
	session: LobbySession;
	ready: boolean;
	canReset: boolean;
	studios: boolean;
	onSave: (id: string) => void;
	onReset: () => void;
	onLink: (event: MouseEvent<HTMLAnchorElement>, path: string) => void;
	onLaunch: (
		event: MouseEvent<HTMLAnchorElement>,
		game: GameDefinition,
	) => void;
};

export default function Lobby(props: LobbyProps) {
	const {
		favouritesOnly,
		favourites,
		session,
		ready,
		canReset,
		studios,
		onSave,
		onReset,
		onLink,
		onLaunch,
	} = props;
	const featured = games.find((game) => game.id === "mines")!;
	const savedGames = games.filter((game) => favourites.includes(game.id));
	const cards = (entries: readonly GameDefinition[], compact = false) =>
		entries.map((game) => (
			<GameTile
				key={game.id}
				game={game}
				saved={favourites.includes(game.id)}
				onSave={() => onSave(game.id)}
				onLaunch={onLaunch}
				compact={compact}
			/>
		));
	return (
		<div className="premium-lobby">
			{!favouritesOnly && (
				<section className="premium-hero" aria-label="Featured game">
					<img
						className="premium-hero-art"
						src="/originals/premium/mines-hero.webp"
						alt=""
						fetchPriority="high"
						onError={(event) => {
							if (
								event.currentTarget.getAttribute("src") !==
								(featured.poster ?? featured.thumbnail)
							)
								event.currentTarget.src =
									featured.poster ?? featured.thumbnail;
						}}
					/>
					<div className="premium-hero-copy">
						<span className="premium-feature-label">
							<Gem size={15} aria-hidden="true" /> Featured
							original
						</span>
						<h1>{featured.title}</h1>
						<p>
							{featured.description} Reveal a tile or cash out
							after any gem.
						</p>
						<div className="premium-hero-actions">
							{featured.status === "available" ? (
								<a
									className="premium-play oa-play"
									href={featured.route}
									aria-label="Play Mines"
									onClick={(event) =>
										onLaunch(event, featured)
									}
								>
									<Play size={16} fill="currentColor" /> Play
									Mines <ArrowRight size={18} />
								</a>
							) : (
								<button disabled className="premium-play">
									Coming soon
								</button>
							)}
							<span className="premium-hero-notice">
								<Coins size={13} /> Play coins - no cash value
							</span>
						</div>
					</div>
				</section>
			)}
			<section
				className="premium-library"
				aria-label={
					favouritesOnly ? "Favourite games" : "Original games"
				}
			>
				<div className="premium-section-head">
					<div className="premium-title">
						{favouritesOnly ? (
							<Heart aria-hidden="true" />
						) : (
							<Gamepad2 aria-hidden="true" />
						)}
						{favouritesOnly ? (
							<h1>Favourites</h1>
						) : (
							<h2>Game library</h2>
						)}
					</div>
					{!favouritesOnly && (
						<div
							className="premium-categories"
							role="group"
							aria-label="Browse games"
						>
							<button type="button" aria-pressed="true">
								<Layers3 size={14} /> Originals
							</button>
							{studios ? (
								<a
									href="/dev/studios"
									onClick={(event) =>
										onLink(event, "/dev/studios")
									}
								>
									Studio &amp; virtual
								</a>
							) : (
								<button
									type="button"
									disabled
									title="Studio games are unavailable"
								>
									<LockKeyhole size={13} /> Studio
								</button>
							)}
						</div>
					)}
				</div>
				{favouritesOnly && !savedGames.length ? (
					<p className="premium-empty">
						Save a game with its heart to find it here.{" "}
						<a href="/" onClick={(event) => onLink(event, "/")}>
							Browse originals
						</a>
					</p>
				) : (
					<div className="premium-poster-row">
						{cards(favouritesOnly ? savedGames : games)}
					</div>
				)}
			</section>
			{!favouritesOnly && (
				<div className="premium-shelves">
					<section aria-labelledby="premium-recent">
						<div className="premium-shelf-head">
							<History size={17} />
							<h2 id="premium-recent">Recently played</h2>
						</div>
						{session.recent.length ? (
							<div className="premium-small-row">
								{cards(session.recent, true)}
							</div>
						) : (
							<p>
								{ready
									? "Your recent games will appear after your first round."
									: "Waiting for your play history."}
							</p>
						)}
					</section>
					<section aria-labelledby="premium-saved">
						<div className="premium-shelf-head">
							<Heart size={17} />
							<h2 id="premium-saved">Favourites</h2>
							{savedGames.length > 0 && (
								<a
									href="/favourites"
									onClick={(event) =>
										onLink(event, "/favourites")
									}
								>
									View all <ArrowRight size={13} />
								</a>
							)}
						</div>
						{savedGames.length ? (
							<div className="premium-small-row">
								{cards(savedGames, true)}
							</div>
						) : (
							<p>Tap a heart on a game to save it here.</p>
						)}
					</section>
				</div>
			)}
			<section className="premium-summary" aria-label="Session summary">
				<div className="premium-summary-title">
					<Clock3 size={17} />
					<h2>Session summary</h2>
				</div>
				<SessionFigures session={session} ready={ready} />
				<button
					className="premium-reset"
					type="button"
					onClick={onReset}
					disabled={!canReset}
				>
					<RotateCcw size={14} /> Reset wallet
				</button>
			</section>
			{favouritesOnly && (
				<footer className="premium-disclaimer">
					<Coins size={14} /> Play coins - no cash value
				</footer>
			)}
		</div>
	);
}
