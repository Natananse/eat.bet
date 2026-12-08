import { useState } from "react";
import {
	ChevronRight,
	ExternalLink,
	Gamepad2,
	Heart,
	Play,
} from "lucide-react";

import { getProviderOffers } from "./provider-offers.js";

export default function CatalogCard({ game, saved, onSave, onSelect }) {
	const [missingArt, setMissingArt] = useState(false);
	const { embed, offer } = getProviderOffers(game);
	const studioDemo = embed || offer?.kind === "demo";
	const available = studioDemo || game.kenoId;
	const sourceLabel =
		game.name +
		" on PlayCassa" +
		(game.sourceRequiresAccount ? " · sign-in required" : "");
	let action = "Game details";
	if (studioDemo) action = "Play free demo";
	else if (game.kenoId) action = "Play eat.bet Keno";
	const ActionIcon = available ? Play : ChevronRight;
	return (
		<article
			className={
				"game-card" +
				(game.kenoId && !studioDemo ? " local-keno-card" : "")
			}
		>
			<button
				className="play-card"
				onClick={(event) => onSelect(game, event)}
				aria-label={action + " — " + game.name}
			>
				<span className="cover">
					{game.image && !missingArt ? (
						<img
							src={game.image}
							alt=""
							width={240}
							height={240}
							loading="lazy"
							decoding="async"
							onError={() => setMissingArt(true)}
						/>
					) : (
						<span className="cover-fallback" aria-hidden="true">
							<Gamepad2 size={28} />
							<strong>{game.name}</strong>
						</span>
					)}
					{game.fresh && <span className="new-pill">New</span>}
					<span className="hover-play">
						<i>
							<ActionIcon
								size={20}
								fill={available ? "currentColor" : "none"}
							/>
						</i>
						<strong>{action}</strong>
					</span>
				</span>
				<span className="card-name" title={game.name}>
					{game.name}
				</span>
				<span className="provider" title={game.provider}>
					{game.provider || "Provider unavailable"}
				</span>
			</button>
			{game.kenoId && !studioDemo && game.sourceUrl && (
				<a
					className="original-game-link"
					href={game.sourceUrl}
					target="_blank"
					rel="noopener noreferrer"
					aria-label={sourceLabel}
					title={sourceLabel}
				>
					<ExternalLink size={13} aria-hidden="true" />
				</a>
			)}
			<button
				className={"save-game" + (saved ? " saved" : "")}
				aria-pressed={saved}
				aria-label={
					(saved ? "Remove " : "Save ") + game.name + " favourite"
				}
				onClick={() => onSave(game.id)}
			>
				<Heart size={13} fill={saved ? "currentColor" : "none"} />
			</button>
		</article>
	);
}
