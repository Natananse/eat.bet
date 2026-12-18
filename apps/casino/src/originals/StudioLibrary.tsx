import { useEffect, useMemo, useState, type CSSProperties } from "react";
import {
	ChevronDown,
	Grid2X2,
	Heart,
	LockKeyhole,
	Play,
	Search,
	X,
} from "lucide-react";
import {
	footballCategory,
	studioCategories,
	type StudioGame,
} from "./studioCatalog";
import "./studioLibrary.css";

import atlas from "./studio-art/atlas.webp";
import editionAtlas from "./studio-art/editions.webp";
import footballAtlas from "./studio-art/football.webp";
const editions: Readonly<Record<string, number>> = {
	"classic keno": 0,
	"fast keno": 1,
	"super keno": 2,
	"insta keno": 3,
	"power keno": 4,
	"multi hot keno": 5,
	"multi hot megawin": 6,
	"multi hot strike": 7,
	"multi hot 5 wild ways": 8,
	"chicken road ice": 9,
	"chicken road zombies": 10,
	"chicken road race": 11,
	"chicken road gold": 12,
	"chicken road vegas": 13,
	"fish road": 14,
	"mini roulette": 15,
};
const pageSize = 24;
const availability = [
	{ id: "all", title: "All games" },
	{ id: "available", title: "Playable" },
	{ id: "catalog_only", title: "Catalog only" },
] as const;

const themes: readonly [RegExp, number[]][] = [
	[/keno|bingo/i, [4]],
	[/plinko|drop|mega block/i, [13]],
	[/chicken|roast|eggspanding|farm|rabbit/i, [6]],
	[/avia|jet.?x|air|flyer|crash|rocket/i, [3]],
	[/road|race|cricket|penalty|kick off/i, [7]],
	[/roulette|spin|hi-lo/i, [5]],
	[/book|spell/i, [8]],
	[/crown|royal/i, [9]],
	[/dice/i, [11]],
	[/buffalo|safari|simba|animal|monkey/i, [15]],
	[/tut|luxor/i, [12]],
	[/green slot/i, [1]],
	[/blue slot/i, [2]],
	[/gem|diamond|crystal|mine|starburst|frost/i, [2]],
	[/gold|forge|thunder coins|888/i, [1]],
	[/chest|coin|bag|fortune|fortuna|treasure|rich|pot|buried|ፎርቹን/i, [14, 1]],
	[/fruit|sweet|candy|sunshine|juicy/i, [10, 0]],
	[/hot|burn|flam|sizzl|blaz|hell|seven|streak|777/i, [0, 1, 10, 2]],
	[/clover|luck/i, [4, 9, 10]],
];

function titleHash(value: string) {
	let hash = 2166136261;
	for (const char of value)
		hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
	return hash >>> 0;
}

// The atlas is original library art. A locally commissioned title cover can take its place.
export function studioCoverStyle(game: StudioGame): CSSProperties {
	if (game.footballCover) {
		return {
			backgroundImage: `url("${footballAtlas}")`,
			backgroundSize: "100% auto",
			backgroundPosition: `center ${game.footballCover}`,
		};
	}
	const hash = titleHash(game.id);
	if (
		game.thumbnail &&
		/^\/originals\/studio\/[a-z0-9_./-]+\.(?:webp|png|jpe?g|avif)$/i.test(
			game.thumbnail,
		) &&
		game.thumbnail !== atlas
	)
		return {
			backgroundImage: `url("${game.thumbnail}")`,
			backgroundSize: "cover",
			backgroundPosition: "center",
		};
	const choices = themes.find(([pattern]) =>
		pattern.test(game.title),
	)?.[1] ?? [0, 1, 2, 8, 9, 10, 14];
	const key = game.title
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
	const edition =
		key === "classic keno" && game.provider === "BC Originals"
			? undefined
			: /olympus|^3 thunders$/i.test(game.title)
				? 7
				: editions[key];
	const index = edition ?? choices[hash % choices.length];
	return {
		backgroundImage: `url("${edition === undefined ? atlas : editionAtlas}")`,
		backgroundSize: "400% 400%",
		backgroundPosition: `${((index % 4) * 100) / 3}% ${(Math.floor(index / 4) * 100) / 3}%`,
		filter: `hue-rotate(${(hash % 13) - 6}deg)`,
	};
}

function Card({
	game,
	onLaunch,
	saved,
	onSave,
}: {
	game: StudioGame;
	onLaunch: (game: StudioGame) => void;
	saved: boolean;
	onSave?: (id: string) => void;
}) {
	const available = game.status === "available";
	const content = (
		<>
			<div className="sl-art" aria-hidden="true">
				<span style={studioCoverStyle(game)} />
				{available ? (
					<i className="sl-play">
						<Play size={14} fill="currentColor" />
					</i>
				) : (
					<i className="sl-lock">
						<LockKeyhole size={11} /> Catalog only
					</i>
				)}
			</div>
			<div className="sl-caption">
				<strong>{game.title}</strong>
				<small>{game.provider}</small>
			</div>
		</>
	);
	return (
		<article
			className={"sl-card" + (available ? " sl-available" : "")}
			aria-label={`${game.title}, ${game.provider}${available ? "" : ", catalog only"}`}
		>
			{available ? (
				<a
					href={game.route}
					aria-label={`Play ${game.title} by ${game.provider}`}
					onClick={(event) => {
						if (
							event.button !== 0 ||
							event.metaKey ||
							event.ctrlKey ||
							event.shiftKey ||
							event.altKey
						)
							return;
						event.preventDefault();
						onLaunch(game);
					}}
				>
					{content}
				</a>
			) : (
				<div>{content}</div>
			)}
			{onSave && (
				<button
					type="button"
					className="sl-save"
					aria-pressed={saved}
					aria-label={`${saved ? "Remove" : "Save"} ${game.title} by ${game.provider} favourite`}
					onClick={() => onSave(game.id)}
				>
					<Heart size={15} fill={saved ? "currentColor" : "none"} />
				</button>
			)}
		</article>
	);
}

export function StudioLibrary({
	games,
	onLaunch,
	initialCategory,
	favourites = [],
	onSave,
}: {
	games: readonly StudioGame[];
	onLaunch: (game: StudioGame) => void;
	initialCategory?: string;
	favourites?: readonly string[];
	onSave?: (id: string) => void;
}) {
	const firstCategory = studioCategories.some((c) => c.id === initialCategory)
		? initialCategory!
		: "";
	const [category, setCategory] = useState(firstCategory);
	const [status, setStatus] =
		useState<(typeof availability)[number]["id"]>("all");
	const [query, setQuery] = useState("");
	const [limit, setLimit] = useState(pageSize);
	useEffect(() => {
		setCategory(firstCategory);
		setLimit(pageSize);
	}, [firstCategory]);
	const matches = useMemo(() => {
		const terms = query
			.trim()
			.toLocaleLowerCase()
			.split(/\s+/u)
			.filter(Boolean);
		const selected = studioCategories.find((item) => item.id === category);
		const order = selected
			? new Map(selected.gameIds.map((id, i) => [id, i]))
			: null;
		const matches = games.filter((game) => {
			if (category && !game.categoryIds.includes(category)) return false;
			const text = [game.title, game.provider, game.service]
				.join(" ")
				.toLocaleLowerCase();
			return terms.every((term) => text.includes(term));
		});
		if (order)
			matches.sort(
				(a, b) =>
					(order.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
					(order.get(b.id) ?? Number.MAX_SAFE_INTEGER),
			);
		else if (!terms.length)
			matches.sort(
				(a, b) =>
					Number(b.status === "available") -
					Number(a.status === "available"),
			);
		return matches;
	}, [games, query, category]);
	const playableCount = matches.filter(
		(game) => game.status === "available",
	).length;
	const counts = {
		all: matches.length,
		available: playableCount,
		catalog_only: matches.length - playableCount,
	};
	const filtered =
		status === "all"
			? matches
			: matches.filter((game) => game.status === status);
	const demos = footballCategory.gameIds.length;
	function reset() {
		setQuery("");
		setStatus("all");
		setCategory("");
		setLimit(pageSize);
	}
	return (
		<section className="studio-library" aria-labelledby="sl-title">
			<header className="sl-header">
				<div>
					<h1 id="sl-title">Studio games</h1>
					<p>
						{(games.length - demos).toLocaleString()} catalog titles
						{" · "}
						{demos} virtual football demos
					</p>
				</div>
				<div className="sl-search">
					<Search size={17} aria-hidden="true" />
					<input
						type="search"
						aria-label="Search studio games"
						placeholder="Search games or providers"
						value={query}
						onChange={(event) => {
							setQuery(event.target.value);
							setLimit(pageSize);
						}}
					/>
					{query && (
						<button
							type="button"
							aria-label="Clear game search"
							onClick={() => {
								setQuery("");
								setLimit(pageSize);
							}}
						>
							<X size={15} />
						</button>
					)}
				</div>
			</header>
			<div className="sl-filters">
				<label className="sl-category">
					<Grid2X2 size={15} aria-hidden="true" />
					<select
						aria-label="Game category"
						value={category}
						onChange={(event) => {
							setCategory(event.target.value);
							setLimit(pageSize);
						}}
					>
						<option value="">All categories</option>
						{studioCategories.map((c) => (
							<option key={c.id} value={c.id}>
								{c.title}
							</option>
						))}
					</select>
					<ChevronDown size={14} aria-hidden="true" />
				</label>
				<div
					className="sl-status-filters"
					role="group"
					aria-label="Game availability"
				>
					{availability.map((item) => (
						<button
							key={item.id}
							type="button"
							aria-label={item.title}
							aria-pressed={status === item.id}
							onClick={() => {
								setStatus(item.id);
								setLimit(pageSize);
							}}
						>
							{item.title}
							<small aria-hidden="true">{counts[item.id]}</small>
						</button>
					))}
				</div>
				<span className="sl-result" role="status">
					{filtered.length.toLocaleString()}{" "}
					{filtered.length === 1 ? "game" : "games"}
				</span>
			</div>
			{filtered.length ? (
				<div className="sl-grid">
					{filtered.slice(0, limit).map((game) => (
						<Card
							key={game.id}
							game={game}
							onLaunch={onLaunch}
							saved={favourites.includes(game.id)}
							onSave={onSave}
						/>
					))}
				</div>
			) : (
				<div className="sl-empty">
					<Search size={25} />
					<h2>No games found</h2>
					<button type="button" onClick={reset}>
						Clear filters
					</button>
				</div>
			)}
			{filtered.length > limit && (
				<footer className="sl-more">
					<span>
						Showing {limit} of {filtered.length.toLocaleString()}
					</span>
					<button
						type="button"
						onClick={() => setLimit((value) => value + pageSize)}
					>
						Show more games <ChevronDown size={15} />
					</button>
				</footer>
			)}
		</section>
	);
}

export default StudioLibrary;
