import React, {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	ArrowRight,
	ArrowUpRight,
	BookOpen,
	ChevronLeft,
	ChevronRight,
	CircleHelp,
	Dice5,
	Gamepad2,
	Grid2X2,
	Heart,
	History,
	House,
	Flame,
	Gem,
	Rocket,
	CirclePlay,
	Shapes,
	Star,
	Search,
	ShieldCheck,
	Sparkles,
	UserRound,
	Wallet,
	X,
} from "lucide-react";
import Account from "./Account.jsx";
import Game from "./Game.jsx";
import { api } from "./api.js";

import CatalogCard from "./CatalogCard.jsx";
import ProviderGame from "./ProviderGame.jsx";
import { getDemoPlayers } from "./provider-offers.js";
import {
	categories,
	categoryBySlug,
	categoryFromUrl,
	categoryPath,
	listGames,
	resolveGame,
} from "./catalog.js";

const icons = {
	lobby: House,
	"free-demos": CirclePlay,
	hot: Flame,
	popular: Star,
	"crash-games": Rocket,
	slots: Grid2X2,
	"popular-slots": Gem,
	"keno-and-spin": Dice5,
	new: Sparkles,
	originals: Gamepad2,
	favourites: Heart,
	"recently-played": History,
};
const pageSize = 40;
const credits = (v) =>
	(v / 100).toLocaleString("en", {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	});
const favKey = "eatbet.favourites.v1";

function playerFromHistory() {
	const game = resolveGame(history.state?.playerId);
	return game && getDemoPlayers(game).primary ? game : null;
}

function Brand() {
	return (
		<span className="brand" aria-label="eat.bet">
			<span className="brand-mark">
				<Dice5 size={22} strokeWidth={2.7} />
			</span>
			eat<span>.bet</span>
		</span>
	);
}
function Info({ view, close }) {
	const ref = useRef(null);
	useEffect(() => {
		const d = ref.current;
		d.showModal();
		return () => d.close();
	}, []);
	const rules = view === "rules";
	return (
		<dialog
			className="lobby-dialog"
			ref={ref}
			onCancel={close}
			onClick={(e) => {
				if (e.target === e.currentTarget) close();
			}}
		>
			<div className="info-body">
				<button
					className="dialog-close"
					aria-label="Close"
					onClick={close}
				>
					<X size={18} />
				</button>
				{rules ? (
					<>
						<BookOpen size={27} />
						<h2>How to play Keno</h2>
						<ol>
							<li>
								Open Keno and Spin, choose a game, and sign in
								to try the local test-credit draw.
							</li>
							<li>
								Add test credits to your wallet. Choose 1–10
								numbers on the board.
							</li>
							<li>
								Set your stake and play. The server draws 20
								different numbers from 1–80.
							</li>
							<li>
								Compare your matches with the game’s payout
								table. Your wallet records the stake and any
								return.
							</li>
						</ol>
					</>
				) : (
					<>
						<ShieldCheck size={27} />
						<h2>About test play</h2>
						<p>
							eat.bet is a local 21+ game catalog. The five Keno
							titles also offer an independent test-credit draw.
							Open Free demos to find games you can play here.
						</p>
						<p>
							Test credits have no cash value. Adding or
							withdrawing them changes the local ledger. Your
							phone number identifies your local account.
						</p>
					</>
				)}
				<button className="primary-button" onClick={close}>
					Back to lobby
				</button>
			</div>
		</dialog>
	);
}
export function App() {
	const [slug, setSlug] = useState(categoryFromUrl);
	const [query, setQuery] = useState("");
	const [pageLimit, setPageLimit] = useState(pageSize);
	const [fav, setFav] = useState(() => {
		try {
			const data = JSON.parse(localStorage.getItem(favKey) || "[]");
			return Array.isArray(data)
				? [
						...new Set(
							data
								.map((id) => resolveGame(id)?.id)
								.filter(Boolean),
						),
					]
				: [];
		} catch {
			return [];
		}
	});
	const [collapsed, setCollapsed] = useState(false);
	const [user, setUser] = useState(null);
	const [wallet, setWallet] = useState({ balance: 0, entries: [] });
	const [account, setAccount] = useState(null);
	const [info, setInfo] = useState(null);
	const [game, setGame] = useState(null);
	const [providerGame, setProviderGame] = useState(playerFromHistory);
	const [error, setError] = useState("");
	const scrollRef = useRef(null);
	const [arrows, setArrows] = useState([false, false]);
	const intent = useRef(null),
		afterAuth = useRef(null),
		walletReturn = useRef(null),
		opener = useRef(null);
	const activeUser = useRef(null);
	const playerOpener = useRef(null);
	const search = useRef(null);
	const refreshWallet = useCallback(async () => {
		const id = activeUser.current?.id;
		if (!id) return;
		try {
			const r = await api("/wallet");
			if (activeUser.current?.id === id) setWallet(r);
		} catch (e) {
			if (activeUser.current?.id === id) setError(e.message);
		}
	}, []);
	const session = useCallback(
		(u) => {
			activeUser.current = u;
			setUser(u);
			if (u) void refreshWallet();
			else {
				setWallet({ balance: 0, entries: [] });
				intent.current = null;
				walletReturn.current = null;
			}
		},
		[refreshWallet],
	);
	useEffect(() => {
		let alive = true;
		api("/session")
			.then((r) => {
				if (alive && r.user && !activeUser.current) session(r.user);
			})
			.catch((e) => {
				if (alive) setError(e.message);
			});
		return () => {
			alive = false;
		};
	}, [session]);
	useEffect(() => {
		const h = () => {
			const next = categoryFromUrl();
			setProviderGame(playerFromHistory());
			if (next !== slug) {
				playerOpener.current = null;
				setSlug(next);
				setQuery("");
				setPageLimit(pageSize);
			}
		};
		window.addEventListener("popstate", h);
		return () => window.removeEventListener("popstate", h);
	}, [slug]);
	const go = (next) => {
		playerOpener.current = null;
		if (history.state?.playerId) {
			if (next === slug) {
				history.back();
				return;
			}
			history.replaceState({}, "", categoryPath(next));
		} else if (location.pathname !== categoryPath(next)) {
			history.pushState({}, "", categoryPath(next));
		}
		setProviderGame(null);
		setPageLimit(pageSize);
		setSlug(next);
		setQuery("");
		window.scrollTo({ top: 0 });
	};
	useEffect(() => {
		const bar = scrollRef.current;
		const inspect = () =>
			setArrows([
				bar.scrollLeft > 1,
				bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 2,
			]);
		const center = () => {
			const a = bar.querySelector('[aria-current="page"]');
			if (a && bar.clientWidth < bar.scrollWidth)
				bar.scrollLeft =
					a.offsetLeft - (bar.clientWidth - a.offsetWidth) / 2;
			inspect();
		};
		center();
		const ob = new ResizeObserver(center);
		ob.observe(bar);
		bar.addEventListener("scroll", inspect, { passive: true });
		return () => {
			ob.disconnect();
			bar.removeEventListener("scroll", inspect);
		};
	}, [slug, collapsed]);
	useEffect(() => {
		if (!account && !game && !providerGame && !info)
			opener.current?.focus({ preventScroll: true });
	}, [account, game, providerGame, info]);
	useEffect(() => {
		document.title =
			(providerGame?.name || categoryBySlug.get(slug).title) +
			" | eat.bet";
	}, [slug, providerGame]);
	useEffect(() => {
		if (!providerGame && playerOpener.current?.isConnected) {
			playerOpener.current.focus({ preventScroll: true });
			playerOpener.current.scrollIntoView({ block: "nearest" });
			playerOpener.current = null;
		}
	}, [providerGame]);
	const remember = (event) => {
		if (event?.currentTarget) opener.current = event.currentTarget;
	};
	const playLocal = (g) => {
		setProviderGame(null);
		if (!activeUser.current) {
			intent.current = g;
			setAccount("login");
		} else setGame(g);
	};
	const selectGame = (g, event) => {
		remember(event);
		if (g.kenoId) return playLocal(g);
		if (getDemoPlayers(g).primary) {
			playerOpener.current = event.currentTarget;
			history.pushState({ playerId: g.id }, "");
			setProviderGame(g);
		}
	};
	const closePlayer = () => {
		setProviderGame(null);
		if (history.state?.playerId) history.back();
	};
	const showWallet = (event) => {
		remember(event);
		if (user) setAccount("wallet");
		else {
			intent.current = "wallet";
			setAccount("login");
		}
	};
	const openAccount = (v, event) => {
		remember(event);
		intent.current = null;
		setAccount(v);
	};
	const closeAccount = () => {
		setAccount(null);
		if (afterAuth.current) {
			const next = afterAuth.current;
			afterAuth.current = null;
			if (next === "wallet") setAccount("wallet");
			else setGame(next);
		} else if (walletReturn.current && activeUser.current) {
			setGame(walletReturn.current);
			walletReturn.current = null;
		}
		intent.current = null;
	};
	const updateSession = (u) => {
		if (u) afterAuth.current = intent.current;
		else afterAuth.current = null;
		session(u);
	};
	const toggleFav = (id) =>
		setFav((current) => {
			const next = current.includes(id)
				? current.filter((x) => x !== id)
				: [...current, id];
			try {
				localStorage.setItem(favKey, JSON.stringify(next));
			} catch {}
			return next;
		});
	const visible = useMemo(
		() => listGames(slug, query, fav, wallet.entries),
		[slug, query, fav, wallet.entries],
	);
	const saved = useMemo(() => new Set(fav), [fav]);
	const title = categoryBySlug.get(slug).title;
	const showInfo = (v, e) => {
		remember(e);
		setInfo(v);
	};
	return (
		<div className={"lobby-shell" + (collapsed ? " is-collapsed" : "")}>
			<aside className="sidebar" aria-label="Casino sidebar">
				<div className="side-head">
					<button
						className="brand-link"
						aria-label="eat.bet lobby"
						onClick={() => go("lobby")}
					>
						<Brand />
					</button>
					<button
						className="collapse-control"
						aria-label={
							collapsed ? "Expand sidebar" : "Collapse sidebar"
						}
						onClick={() => setCollapsed((c) => !c)}
					>
						{collapsed ? (
							<ChevronRight size={18} />
						) : (
							<ChevronLeft size={18} />
						)}
					</button>
				</div>
				<div className="side-inner">
					<button className="wallet-promo" onClick={showWallet}>
						<div>
							<strong>
								YOUR TEST
								<br />
								WALLET
							</strong>
							<span>
								{user
									? credits(wallet.balance) + " credits"
									: "Add test credits"}{" "}
								<ArrowUpRight size={13} />
							</span>
						</div>
						<Wallet size={46} strokeWidth={1.4} />
					</button>
					<div className="side-panel">
						<p>Games</p>
						<button title="Games" onClick={() => go("lobby")}>
							<Gamepad2 /> <span>Games</span>
						</button>
						<button
							title="Free demos"
							onClick={() => go("free-demos")}
						>
							<CirclePlay />
							<span>Free demos</span>
						</button>
						<button
							title="Favourites"
							onClick={() => go("favourites")}
						>
							<Heart />
							<span>Favourites</span>
						</button>
					</div>
					<div className="side-panel">
						<p>Player account</p>
						<button
							className="side-wallet"
							title="Wallet"
							onClick={showWallet}
						>
							<Wallet />
							<span>Wallet</span>
							<ArrowRight size={15} />
						</button>
					</div>
					<div className="side-panel">
						<button
							title="How to play"
							onClick={(e) => showInfo("rules", e)}
						>
							<CircleHelp />
							<span>How to play</span>
						</button>
					</div>
				</div>
			</aside>
			<div className="main-col">
				<header className="topbar">
					<div className="context-links">
						<button onClick={() => go("lobby")}>
							<Grid2X2 />
							Casino
						</button>
						<button onClick={showWallet}>
							<Wallet />
							Wallet
						</button>
					</div>
					<div className="head-user">
						<span className="test-mode">
							<i />
							Test credits
						</span>
						{user ? (
							<>
								<button
									className="balance"
									onClick={showWallet}
								>
									<Wallet size={16} />
									{credits(wallet.balance)}
								</button>
								<button
									className="round-button"
									aria-label="My account"
									onClick={showWallet}
								>
									<UserRound size={18} />
								</button>
							</>
						) : (
							<>
								<button
									onClick={(e) => openAccount("login", e)}
								>
									Login
								</button>
								<button
									className="register"
									onClick={(e) => openAccount("register", e)}
								>
									Register <ArrowRight size={15} />
								</button>
							</>
						)}
					</div>
				</header>
				{providerGame && (
					<main>
						<ProviderGame
							key={providerGame.id}
							game={providerGame}
							onClose={closePlayer}
						/>
					</main>
				)}
				<main hidden={Boolean(providerGame)}>
					<div className="search-line">
						<label>
							<Search size={20} />
							<input
								ref={search}
								type="search"
								value={query}
								onChange={(e) => {
									setQuery(e.target.value);
									setPageLimit(pageSize);
								}}
								placeholder="Search games"
								aria-label="Search games"
							/>
							{query && (
								<button
									aria-label="Clear search"
									onClick={() => {
										setQuery("");
										setPageLimit(pageSize);
										search.current.focus();
									}}
								>
									<X size={17} />
								</button>
							)}
						</label>
					</div>
					<nav className="category-rail" aria-label="Game categories">
						{arrows[0] && (
							<button
								className="rail-arrow"
								aria-label="Scroll categories left"
								onClick={() =>
									scrollRef.current.scrollBy({
										left: -220,
										behavior: "smooth",
									})
								}
							>
								<ChevronLeft size={16} />
							</button>
						)}
						<div className="category-scroller" ref={scrollRef}>
							{categories.map((c) => {
								const Icon = icons[c.slug] || Shapes;
								return (
									<a
										href={categoryPath(c.slug)}
										key={c.slug}
										aria-current={
											c.slug === slug ? "page" : undefined
										}
										onClick={(e) => {
											if (
												!e.metaKey &&
												!e.ctrlKey &&
												!e.shiftKey &&
												!e.altKey
											) {
												e.preventDefault();
												go(c.slug);
											}
										}}
									>
										<Icon size={16} />
										{c.title}
									</a>
								);
							})}
						</div>
						{arrows[1] && (
							<button
								className="rail-arrow"
								aria-label="Scroll categories right"
								onClick={() =>
									scrollRef.current.scrollBy({
										left: 220,
										behavior: "smooth",
									})
								}
							>
								<ChevronRight size={16} />
							</button>
						)}
					</nav>
					<section className="catalog" aria-label={title}>
						<h1>{title}</h1>
						<p className="game-count" aria-live="polite">
							{visible.length.toLocaleString("en")}{" "}
							{visible.length === 1 ? "game" : "games"}
						</p>
						{visible.length === 0 ? (
							<div className="empty-state">
								<Search />
								<p>
									{query
										? "No games found in this category."
										: slug === "favourites"
											? "Save games using the heart on a cover."
											: slug === "recently-played"
												? "Your played games will appear here."
												: "No games in this category."}
								</p>
								<button
									onClick={() => {
										setQuery("");
										go("lobby");
									}}
								>
									Browse games <ArrowRight size={14} />
								</button>
							</div>
						) : (
							<>
								<div className="game-grid">
									{visible.slice(0, pageLimit).map((g) => (
										<CatalogCard
											key={g.id}
											game={g}
											saved={saved.has(g.id)}
											onSelect={selectGame}
											onSave={toggleFav}
										/>
									))}
								</div>
								{pageLimit < visible.length && (
									<div className="catalog-more">
										<p>
											Showing{" "}
											{pageLimit.toLocaleString("en")} of{" "}
											{visible.length.toLocaleString(
												"en",
											)}{" "}
											games
										</p>
										<button
											type="button"
											onClick={() =>
												setPageLimit(
													(limit) => limit + pageSize,
												)
											}
										>
											Load more games
										</button>
									</div>
								)}
							</>
						)}
					</section>
				</main>
				<footer className="lobby-footer">
					<div className="foot-content">
						<div>
							<Brand />
							<p>
								Browse the eat.bet game catalog.
								<br />
								Try local Keno with test credits.
							</p>
						</div>
						<div>
							<h3>Player support</h3>
							<button onClick={(e) => showInfo("rules", e)}>
								How to play
							</button>
							<button onClick={showWallet}>Wallet history</button>
						</div>
						<div>
							<h3>About eat.bet</h3>
							<button onClick={(e) => showInfo("about", e)}>
								Test play
							</button>
							<button onClick={() => go("originals")}>
								Original games
							</button>
						</div>
					</div>
					<div className="foot-bottom">
						<span>© {new Date().getFullYear()} eat.bet</span>
						<span>Test credits only</span>
						<strong>21+</strong>
					</div>
				</footer>
			</div>
			<nav className="mobile-actions" aria-label="Player navigation">
				<button onClick={() => go("lobby")}>
					<Gamepad2 />
					Lobby
				</button>
				<button onClick={showWallet}>
					<Wallet />
					{user ? credits(wallet.balance) : "Wallet"}
				</button>
				<button
					onClick={user ? showWallet : (e) => openAccount("login", e)}
				>
					<UserRound />
					{user ? "Account" : "Log in"}
				</button>
			</nav>
			{error && (
				<div className="status-error" role="alert">
					{error}
					<button
						aria-label="Dismiss error"
						onClick={() => setError("")}
					>
						<X size={15} />
					</button>
				</div>
			)}
			{account && (
				<Account
					view={account}
					setView={setAccount}
					user={user}
					onSession={updateSession}
					onClose={closeAccount}
					balanceChanged={refreshWallet}
				/>
			)}
			{game?.kenoId && (
				<Game
					playerId={user?.id}
					game={{
						...game,
						id: game.kenoId,
						image: "/art/" + game.kenoId + ".webp",
					}}
					balance={wallet.balance}
					onClose={() => setGame(null)}
					onWallet={() => {
						walletReturn.current = game;
						setGame(null);
						setAccount("wallet");
					}}
					onSettled={(r) => {
						if (activeUser.current?.id !== user?.id) return;
						setWallet((w) => ({ ...w, balance: r.balanceMinor }));
						void refreshWallet();
					}}
				/>
			)}
			{info && <Info view={info} close={() => setInfo(null)} />}
		</div>
	);
}
