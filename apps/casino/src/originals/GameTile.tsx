import { ArrowUpRight, Heart } from "lucide-react";
import type { MouseEvent } from "react";
import type { GameDefinition } from "./games";

export function GameTile({
	game,
	saved,
	onSave,
	onLaunch,
	compact = false,
}: {
	game: GameDefinition;
	saved: boolean;
	onSave: () => void;
	onLaunch: (
		event: MouseEvent<HTMLAnchorElement>,
		game: GameDefinition,
	) => void;
	compact?: boolean;
}) {
	const available = game.status === "available";
	const content = (
		<>
			<div className="pg-art">
				<img
					src={game.poster ?? game.thumbnail}
					alt=""
					loading="lazy"
					onError={(event) => {
						const image = event.currentTarget;
						if (image.getAttribute("src") !== game.thumbnail)
							image.src = game.thumbnail;
					}}
				/>
			</div>
			<div className="pg-caption">
				<span>{game.title}</span>
			</div>
			{available && (
				<i className="pg-enter" aria-hidden="true">
					<ArrowUpRight size={18} />
				</i>
			)}
		</>
	);
	return (
		<article
			className={`pg-card pg-${game.id}${compact ? " pg-compact" : ""}${available ? "" : " is-soon"}`}
		>
			{available ? (
				<a
					href={game.route}
					onClick={(event) => onLaunch(event, game)}
					aria-label={`Play ${game.title}`}
				>
					{content}
				</a>
			) : (
				<div aria-label={`${game.title}, coming soon`}>{content}</div>
			)}
			<small className="pg-detail">
				{available ? game.detail : "Coming soon"}
			</small>
			{!compact && (
				<button
					className="pg-save"
					type="button"
					aria-label={`${saved ? "Remove" : "Save"} ${game.title} favourite`}
					aria-pressed={saved}
					onClick={onSave}
				>
					<Heart
						size={16}
						aria-hidden="true"
						fill={saved ? "currentColor" : "none"}
					/>
				</button>
			)}
		</article>
	);
}
