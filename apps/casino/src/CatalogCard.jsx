import { useState } from "react";
import { Gamepad2, Heart, Play } from "lucide-react";

import { hasFreeDemo } from "./provider-offers.js";

export default function CatalogCard({ game, saved, onSave, onSelect }) {
	const [missingArt, setMissingArt] = useState(false);
	const available = hasFreeDemo(game);
	const action = game.kenoId ? "Play eat.bet Keno" : "Play free demo";
	return (
		<article className="game-card">
			<button
				className="play-card"
				onClick={(event) => onSelect(game, event)}
				disabled={!available}
				aria-label={
					(available ? action : "Unavailable on eat.bet") +
					" — " +
					game.name
				}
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
					{available && (
						<span className="hover-play">
							<i>
								<Play size={20} fill="currentColor" />
							</i>
							<strong>{action}</strong>
						</span>
					)}
				</span>
				<span className="card-name" title={game.name}>
					{game.name}
				</span>
				<span className="provider" title={game.provider}>
					{available
						? game.provider || "Studio demo"
						: "Unavailable on eat.bet"}
				</span>
			</button>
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
