import type { MouseEvent } from "react";
import { Heart, LockKeyhole, Play } from "lucide-react";
import type { GameDefinition } from "./games";

export function GameTile({
	game,
	saved,
	onSave,
	onLaunch,
}: {
	game: GameDefinition;
	saved: boolean;
	onSave: () => void;
	onLaunch: (e: MouseEvent<HTMLAnchorElement>, game: GameDefinition) => void;
}) {
	const available = game.status === "available";
	const content = (
		<>
			<span className="oa-tile-art">
				<img src={game.thumbnail} alt="" />
				{!available && (
					<span className="oa-soon">
						<LockKeyhole size={11} aria-hidden="true" />
						Coming soon
					</span>
				)}
			</span>
			<span className="oa-card-info">
				<span>
					<strong>{game.title}</strong>
					<small>{game.provider}</small>
				</span>
				<span className="oa-tile-action" aria-hidden="true">
					{available ? (
						<Play size={16} fill="currentColor" />
					) : (
						<LockKeyhole size={15} />
					)}
				</span>
			</span>
		</>
	);
	return (
		<article className={"oa-card" + (available ? "" : " is-soon")}>
			{available ? (
				<a
					href={game.route}
					aria-label={"Play " + game.title}
					onClick={(e) => onLaunch(e, game)}
				>
					{content}
				</a>
			) : (
				<button
					type="button"
					aria-label={game.title + " — Coming soon"}
					disabled
				>
					{content}
				</button>
			)}
			<button
				className={"oa-save" + (saved ? " is-saved" : "")}
				aria-label={
					(saved ? "Remove " : "Save ") + game.title + " favourite"
				}
				aria-pressed={saved}
				onClick={onSave}
			>
				<Heart size={15} fill={saved ? "currentColor" : "none"} />
			</button>
		</article>
	);
}
