import {
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
	type MouseEvent,
} from "react";
import {
	ArrowLeft,
	ChevronDown,
	Coins,
	Gamepad2,
	Grid2X2,
	Heart,
	LockKeyhole,
	UserRound,
	X,
} from "lucide-react";
import Account from "../Account.jsx";
import { api } from "../api.js";
import { games, type GameDefinition } from "./games";
import { launchGame, playerFor } from "./providers";
import { getSnapshot, subscribe } from "./wallet";

import { coinFormat } from "./coins";
import { Modal, WalletPanel } from "./WalletPanel";
import { GameTile } from "./GameTile";
import { StudioLibrary } from "./StudioLibrary";
import {
	studioById,
	studioCategories,
	studioGames,
	type StudioGame,
} from "./studioCatalog";
import ProviderGame from "../ProviderGame.jsx";

const favouriteKey = "eatbet.originals.favourites.v1";
type Player = { id: string; phone: string };
type Panel = "wallet" | "login" | "register" | "profile" | null;
const cleanPath = () => window.location.pathname.replace(/\/$/, "") || "/";

function savedFavourites(): string[] {
	try {
		const saved: unknown = JSON.parse(
			localStorage.getItem(favouriteKey) || "[]",
		);
		return Array.isArray(saved)
			? saved.filter(
					(id) =>
						studioById.has(id) ||
						games.some((game) => game.id === id),
				)
			: [];
	} catch {
		return [];
	}
}

export function Arcade() {
	const [path, setPath] = useState(cleanPath);
	const [favourites, setFavourites] = useState(savedFavourites);
	const opener = useRef<HTMLElement | null>(null);
	const lobbyLocation = useRef({ path: "/", scroll: 0 });
	const [libraryPath, setLibraryPath] = useState(() => {
		const url = cleanPath();
		return url === "/favourites" || url.startsWith("/games/category/")
			? url
			: "/";
	});
	const [panel, setPanel] = useState<Panel>(null);
	const [user, setUser] = useState<Player | null>(null);
	const [error, setError] = useState("");
	const balance = useSyncExternalStore(subscribe, getSnapshot).balance;
	const game = games.find((entry) => entry.route === path);
	const Player = game?.status === "available" ? playerFor(game) : undefined;
	const studio = path.startsWith("/games/studio/")
		? studioById.get(path.split("/").at(-1)!)
		: undefined;
	const browse =
		path === "/" ||
		path === "/favourites" ||
		path.startsWith("/games/category/");
	const favouritesOnly = libraryPath === "/favourites";
	const categoryId = libraryPath.startsWith("/games/category/")
		? libraryPath.split("/").at(-1)
		: undefined;
	const category = studioCategories.find((entry) => entry.id === categoryId);
	const filtered = favouritesOnly
		? games.filter((entry) => favourites.includes(entry.id))
		: games;
	const studios = favouritesOnly
		? studioGames.filter((entry) => favourites.includes(entry.id))
		: studioGames;
	useEffect(() => {
		const update = () => {
			const url = cleanPath();
			setPath(url);
			if (
				url === "/" ||
				url === "/favourites" ||
				url.startsWith("/games/category/")
			)
				setLibraryPath(url);
			setPanel(null);
		};
		const sync = (event: StorageEvent) => {
			if (event.key === favouriteKey) setFavourites(savedFavourites());
		};
		window.addEventListener("popstate", update);
		window.addEventListener("storage", sync);
		let active = true;
		api("/session")
			.then((result) => {
				if (active) setUser(result.user);
			})
			.catch(() => {});
		return () => {
			active = false;
			window.removeEventListener("popstate", update);
			window.removeEventListener("storage", sync);
		};
	}, []);
	useEffect(() => {
		document.title =
			(game?.title ||
				studio?.title ||
				category?.title ||
				(favouritesOnly ? "Favourites" : "Game lobby")) + " | eat.bet";
	}, [game, studio, category, favouritesOnly]);

	function navigate(next: string, scroll = 0) {
		if (browse) lobbyLocation.current = { path, scroll: window.scrollY };
		if (
			next === "/" ||
			next === "/favourites" ||
			next.startsWith("/games/category/")
		)
			setLibraryPath(next);
		if (next !== cleanPath()) history.pushState(null, "", next);
		setPath(next);
		setError("");
		setPanel(null);
		requestAnimationFrame(() => window.scrollTo({ top: scroll }));
	}
	function useLocalLink(event: MouseEvent<HTMLAnchorElement>) {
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
	function browseLink(event: MouseEvent<HTMLAnchorElement>, next: string) {
		if (useLocalLink(event)) {
			navigate(next);
		}
	}
	async function play(
		event: MouseEvent<HTMLAnchorElement>,
		entry: GameDefinition,
	) {
		if (!useLocalLink(event)) return;
		await openGame(entry);
	}
	function returnToLobby() {
		const saved = lobbyLocation.current;
		navigate(saved.path, saved.scroll);
		requestAnimationFrame(() =>
			opener.current?.focus({ preventScroll: true }),
		);
	}
	async function openGame(entry: GameDefinition | StudioGame) {
		opener.current =
			document.activeElement instanceof HTMLElement
				? document.activeElement
				: null;
		try {
			const launch = await launchGame(entry);
			navigate(launch.route);
		} catch (cause) {
			setError(
				cause instanceof Error
					? cause.message
					: "Could not launch game.",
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

	return (
		<div className="originals-shell">
			<header className="oa-top">
				<div className="oa-top-inner">
					<a
						className="oa-brand"
						href="/"
						aria-label="eat.bet lobby"
						onClick={(e) => browseLink(e, "/")}
					>
						<span className="oa-brand-symbol" aria-hidden="true">
							<i />
							<i />
							<i />
						</span>
						eat<span>.bet</span>
					</a>
					<nav
						className="oa-navigation"
						aria-label="Arcade navigation"
					>
						<a
							className={!favouritesOnly ? "current" : ""}
							aria-current={
								browse && !favouritesOnly ? "page" : undefined
							}
							href="/"
							onClick={(e) => browseLink(e, "/")}
						>
							<Grid2X2 size={16} /> Game lobby
						</a>
						<a
							className={favouritesOnly ? "current" : ""}
							aria-current={favouritesOnly ? "page" : undefined}
							href="/favourites"
							onClick={(e) => browseLink(e, "/favourites")}
						>
							<Heart size={16} /> Favourites
						</a>
					</nav>
					<div className="oa-utilities">
						<button
							className="oa-balance"
							aria-label={`Play wallet, ${coinFormat.format(balance)} coins`}
							onClick={() => setPanel("wallet")}
						>
							<span className="oa-coin">
								<Coins size={16} />
							</span>
							<span>{coinFormat.format(balance)}</span>
							<ChevronDown size={13} />
						</button>
						<button
							className="oa-profile"
							aria-label={user ? "My account" : "Log in"}
							title={user ? "My account" : "Log in"}
							onClick={() => setPanel(user ? "profile" : "login")}
						>
							<UserRound size={19} />
						</button>
					</div>
				</div>
			</header>
			<main className={"oa-main" + (browse ? "" : " oa-game-main")}>
				{error && (
					<div className="oa-error" role="alert">
						{error}
						<button
							aria-label="Dismiss"
							onClick={() => setError("")}
						>
							<X size={16} />
						</button>
					</div>
				)}
				<div hidden={!browse}>
					{!category && (
						<section
							className="oa-library"
							aria-label={
								favouritesOnly ? "Favourites" : "Original games"
							}
						>
							<header className="oa-collection-header">
								<div>
									<span className="oa-eyebrow">
										{favouritesOnly
											? "Your collection"
											: "Play with virtual coins"}
									</span>
									<h1>
										{favouritesOnly
											? "Favourites"
											: "eat.bet originals"}
									</h1>
								</div>
								{!favouritesOnly && (
									<span className="oa-live-count">
										<i />{" "}
										{
											games.filter(
												(g) => g.status === "available",
											).length
										}{" "}
										playable
									</span>
								)}
							</header>
							<div className="oa-grid">
								{filtered.map((entry) => (
									<GameTile
										key={entry.id}
										game={entry}
										saved={favourites.includes(entry.id)}
										onSave={() => save(entry.id)}
										onLaunch={(e, g) => void play(e, g)}
									/>
								))}
							</div>
							{favouritesOnly && !favourites.length && (
								<p className="oa-empty">
									Save games with the heart on each card to
									find them here.
								</p>
							)}
						</section>
					)}
					{(!favouritesOnly || studios.length > 0) && (
						<StudioLibrary
							key={libraryPath}
							games={studios}
							onLaunch={(entry) => void openGame(entry)}
							initialCategory={category?.id}
							favourites={favourites}
							onSave={save}
						/>
					)}
				</div>
				{!browse &&
					(studio?.status === "available" ? (
						<ProviderGame
							key={studio.id}
							game={{ id: studio.id, name: studio.title }}
							onClose={returnToLobby}
						/>
					) : (
						<>
							<a
								className="oa-back"
								href={lobbyLocation.current.path}
								onClick={(e) => {
									if (useLocalLink(e)) returnToLobby();
								}}
							>
								<ArrowLeft size={16} /> Back to lobby
							</a>
							{Player ? (
								<Player key={game!.id} />
							) : (
								<section className="oa-upcoming">
									<LockKeyhole size={32} />
									<h1>
										{studio?.title ||
											game?.title ||
											"Game not found"}
									</h1>
									<p>
										{studio
											? "Catalog only · This title has no on-site demo."
											: game?.status === "coming_soon"
												? "Coming soon"
												: "Choose a game from the lobby."}
									</p>
								</section>
							)}
						</>
					))}
			</main>
			<footer className="oa-footer">
				<span>
					<Gamepad2 size={16} /> eat.bet arcade
				</span>
				<span>
					<i /> Play money only
				</span>
			</footer>
			{panel === "wallet" && <WalletPanel close={() => setPanel(null)} />}
			{(panel === "login" || panel === "register") && (
				<Account
					view={panel}
					setView={setPanel}
					user={user}
					onSession={setUser}
					onClose={() => setPanel(null)}
					balanceChanged={() => {}}
				/>
			)}
			{panel === "profile" && user && (
				<Modal title="My account" close={() => setPanel(null)}>
					<p>{user.phone}</p>
					<button
						className="oa-secondary"
						onClick={async () => {
							try {
								await api("/auth/logout", {});
								setUser(null);
								setPanel(null);
							} catch {
								setError("Could not log out. Try again.");
								setPanel(null);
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
