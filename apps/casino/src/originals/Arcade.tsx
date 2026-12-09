import {
	lazy,
	Suspense,
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
	type MouseEvent,
} from "react";
import { ArrowLeft, Database, Heart, X } from "lucide-react";
import { AuthDialog } from "../Account.jsx";
import { api } from "../api.js";
import { games, type GameDefinition } from "./games";
import { launchGame, playerFor } from "./providers";
import { bootstrapWallet, getSnapshot, subscribe } from "./wallet";
import { coinFormat } from "./coins";
import { Modal, WalletPanel } from "./WalletPanel";
import { GameTile } from "./GameTile";

const DevStudios = __SHOW_STUDIO_DEMOS__
	? lazy(() => import("./DevStudios"))
	: undefined;
const favouriteKey = "eatbet.originals.favourites.v1";
const cleanPath = () => window.location.pathname.replace(/\/$/, "") || "/";
const cells = Array.from({ length: 25 }, (_, i) => i);
type Player = { id: string; phone: string };
type Panel = "wallet" | "login" | "register" | "profile" | null;

function savedFavourites(): string[] {
	try {
		const saved: unknown = JSON.parse(
			localStorage.getItem(favouriteKey) || "[]",
		);
		return Array.isArray(saved)
			? saved.filter((id): id is string => typeof id === "string")
			: [];
	} catch {
		return [];
	}
}

function follow(event: MouseEvent<HTMLAnchorElement>) {
	if (
		event.button !== 0 ||
		event.metaKey ||
		event.ctrlKey ||
		event.shiftKey ||
		event.altKey
	)
		return false;
	event.preventDefault();
	return true;
}

function Preview({
	game,
	play,
}: {
	game: GameDefinition;
	play: (event: MouseEvent<HTMLAnchorElement>, game: GameDefinition) => void;
}) {
	return (
		<section
			className={"oa-preview preview-" + game.id}
			id="oa-preview"
			aria-labelledby="oa-preview-title"
		>
			<div className="oa-preview-heading">
				<h2 id="oa-preview-title">{game.title}</h2>
				<p>{game.description}</p>
			</div>
			<div className="oa-preview-visual" aria-hidden="true">
				{game.id === "mines" ? (
					<div className="oa-preview-grid">
						{cells.map((i) => (
							<i key={i} />
						))}
					</div>
				) : (
					<img
						className="oa-preview-symbol"
						src={game.thumbnail}
						alt=""
					/>
				)}
			</div>
			<div className="oa-preview-action">
				{game.status === "available" ? (
					<a
						className="oa-play"
						href={game.route}
						onClick={(e) => play(e, game)}
					>
						Play {game.title}
					</a>
				) : (
					<button className="oa-play" type="button" disabled>
						Coming soon
					</button>
				)}
			</div>
		</section>
	);
}

export function Arcade() {
	const [path, setPath] = useState(cleanPath);
	const [favourites, setFavourites] = useState(savedFavourites);
	const [selected, setSelected] = useState(games[0].id);
	const [panel, setPanel] = useState<Panel>(null);
	const [user, setUser] = useState<Player | null>(null);
	const [error, setError] = useState("");
	const opener = useRef<HTMLElement | null>(null);
	const lastLobby = useRef("/");
	const walletButton = useRef<HTMLButtonElement>(null);
	const wallet = useSyncExternalStore(subscribe, getSnapshot);
	const ready = wallet.walletStatus === "ready";
	const game = games.find((entry) => entry.route === path);
	const ActiveGame =
		game?.status === "available" ? playerFor(game) : undefined;
	const favouritesOnly = path === "/favourites";
	const browse = path === "/" || favouritesOnly;
	const dev =
		DevStudios &&
		(path === "/dev/studios" ||
			path.startsWith("/games/category/") ||
			path.startsWith("/games/studio/"));
	const shown = favouritesOnly
		? games.filter((entry) => favourites.includes(entry.id))
		: games;
	const preview = shown.find((entry) => entry.id === selected) || shown[0];
	const previous =
		wallet.walletVersion === 1
			? games.find((entry) => {
					if (entry.id === "mines")
						return wallet.activeRound || wallet.pending;
					const state =
						wallet[entry.id as "crash" | "dice" | "plinko"];
					return state.activeRound || state.pending;
				})
			: undefined;

	useEffect(() => {
		let live = true;
		const pop = () => {
			setPath(cleanPath());
			setPanel(null);
			setError("");
		};
		const changed = (event: StorageEvent) => {
			if (event.key === favouriteKey || event.key === null)
				setFavourites(savedFavourites());
		};
		window.addEventListener("popstate", pop);
		window.addEventListener("storage", changed);
		void bootstrapWallet().catch(() => {});
		api("/session")
			.then((result) => {
				if (live) setUser(result.user);
			})
			.catch(() => {});
		return () => {
			live = false;
			window.removeEventListener("popstate", pop);
			window.removeEventListener("storage", changed);
		};
	}, []);
	useEffect(() => {
		document.title =
			(game?.title ||
				(favouritesOnly
					? "Favourites"
					: browse
						? "Lobby"
						: dev
							? "Studio demos"
							: "Game not found")) + " | eat.bet";
	}, [game, favouritesOnly, browse, dev]);

	function navigate(next: string) {
		if (browse) lastLobby.current = path;
		if (next !== cleanPath()) history.pushState(null, "", next);
		setPath(next);
		setError("");
		setPanel(null);
		window.scrollTo({ top: 0 });
	}
	function link(event: MouseEvent<HTMLAnchorElement>, next: string) {
		if (follow(event)) navigate(next);
	}
	async function play(
		event: MouseEvent<HTMLAnchorElement>,
		entry: GameDefinition,
	) {
		if (!follow(event)) return;
		opener.current = event.currentTarget;
		try {
			navigate((await launchGame(entry)).route);
		} catch (cause) {
			setError(
				cause instanceof Error
					? cause.message
					: "Could not launch game.",
			);
		}
	}
	function back(event: MouseEvent<HTMLAnchorElement>) {
		if (follow(event)) {
			navigate(lastLobby.current);
			requestAnimationFrame(() =>
				(opener.current?.isConnected
					? opener.current
					: document.querySelector<HTMLElement>(".oa-play")
				)?.focus({ preventScroll: true }),
			);
		}
	}
	function save(id: string) {
		const current = savedFavourites();
		const next = current.includes(id)
			? current.filter((item) => item !== id)
			: [...current, id];
		try {
			localStorage.setItem(favouriteKey, JSON.stringify(next));
			setFavourites(next);
		} catch {
			setError("This browser could not save your favourites.");
		}
	}
	function closePanel() {
		setPanel(null);
		requestAnimationFrame(() =>
			walletButton.current?.focus({ preventScroll: true }),
		);
	}
	const titleBalance = ready
		? coinFormat.format(wallet.balance)
		: wallet.walletStatus === "error"
			? "Unavailable"
			: "Loading…";

	return (
		<div className="originals-shell">
			<header className="oa-top">
				<div className="oa-top-inner">
					<a
						className="oa-brand"
						href="/"
						aria-label="eat.bet lobby"
						onClick={(e) => link(e, "/")}
					>
						eat.bet
					</a>
					<nav
						className="oa-navigation"
						aria-label="Arcade navigation"
					>
						<a
							href="/"
							className={!favouritesOnly ? "current" : ""}
							aria-current={path === "/" ? "page" : undefined}
							onClick={(e) => link(e, "/")}
						>
							Lobby
						</a>
						<a
							href="/favourites"
							className={favouritesOnly ? "current" : ""}
							aria-current={favouritesOnly ? "page" : undefined}
							onClick={(e) => link(e, "/favourites")}
						>
							<Heart aria-hidden="true" /> Favourites
						</a>
					</nav>
					<button
						className="oa-balance"
						type="button"
						ref={walletButton}
						aria-label={`Play wallet, ${titleBalance} play coins`}
						onClick={() => setPanel("wallet")}
					>
						<Database aria-hidden="true" />
						<strong>{titleBalance} </strong>
						<span>play coins</span>
					</button>
				</div>
			</header>
			{wallet.walletVersion === 1 && previous && (
				<aside className="oa-notice" role="status">
					Finish your previous round to open the server wallet.{" "}
					<a
						href={previous.route}
						onClick={(e) => link(e, previous.route)}
					>
						Resume {previous.title}
					</a>
				</aside>
			)}
			{error && (
				<div className="oa-error" role="alert">
					{error}
					<button aria-label="Dismiss" onClick={() => setError("")}>
						<X size={16} />
					</button>
				</div>
			)}
			<main className={browse ? "oa-lobby" : "oa-game-main"}>
				{browse ? (
					<>
						<section
							className="oa-library"
							aria-label={
								favouritesOnly
									? "Favourite games"
									: "Original games"
							}
						>
							<h1>
								{favouritesOnly ? "Favourites" : "Originals"}
							</h1>
							{shown.length ? (
								<div className="oa-game-list">
									{shown.map((entry) => (
										<GameTile
											key={entry.id}
											game={entry}
											selected={preview?.id === entry.id}
											saved={favourites.includes(
												entry.id,
											)}
											onSave={() => save(entry.id)}
											onSelect={() =>
												setSelected(entry.id)
											}
										/>
									))}
								</div>
							) : (
								<p className="oa-empty">
									Save a game with its heart to find it here.{" "}
									<a href="/" onClick={(e) => link(e, "/")}>
										Browse originals
									</a>
								</p>
							)}
							{DevStudios && (
								<a
									className="oa-dev-link"
									href="/dev/studios"
									onClick={(e) => link(e, "/dev/studios")}
								>
									Development studio demos
								</a>
							)}
						</section>
						{preview && <Preview game={preview} play={play} />}
					</>
				) : dev && DevStudios ? (
					<Suspense fallback={<p>Loading…</p>}>
						<DevStudios
							path={path}
							navigate={navigate}
							onSave={save}
							favourites={favourites}
						/>
					</Suspense>
				) : (
					<>
						<a
							className="oa-back"
							href={lastLobby.current}
							onClick={back}
						>
							<ArrowLeft size={16} /> Back to lobby
						</a>
						{ActiveGame ? (
							<ActiveGame key={game?.id} />
						) : (
							<section className="oa-not-found">
								<h1>{game?.title ?? "Game not found"}</h1>
								<p>
									{game?.status === "coming_soon"
										? "Coming soon"
										: "Choose an original from the lobby."}
								</p>
							</section>
						)}
					</>
				)}
			</main>
			{panel === "wallet" && (
				<WalletPanel
					close={closePanel}
					accountName={user?.phone}
					previousTitle={previous?.title}
					onResume={() => {
						if (previous) navigate(previous.route);
					}}
					openAccount={() => setPanel(user ? "profile" : "login")}
				/>
			)}
			{(panel === "login" || panel === "register") && (
				<AuthDialog
					view={panel}
					setView={setPanel}
					onSession={setUser}
					onClose={closePanel}
				/>
			)}
			{panel === "profile" && user && (
				<Modal title="My account" close={closePanel}>
					<p>{user.phone}</p>
					<button
						className="oa-secondary"
						onClick={async () => {
							try {
								await api("/auth/logout", {});
								setUser(null);
								closePanel();
							} catch {
								setError("Could not log out. Try again.");
								closePanel();
							}
						}}
					>
						Log out
					</button>
				</Modal>
			)}
		</div>
	);
}
