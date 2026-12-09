import { ChevronRight, Heart } from "lucide-react";
import type { GameDefinition } from "./games";

export function GameTile({
	game,
	selected,
	saved,
	onSave,
	onSelect,
}: {
	game: GameDefinition;
	selected: boolean;
	saved: boolean;
	onSave: () => void;
	onSelect: () => void;
}) {
	return (
		<div
			className={
				"oa-game-row" +
				(selected ? " is-selected" : "") +
				(game.status === "coming_soon" ? " is-soon" : "")
			}
		>
			<button
				type="button"
				className="oa-game-select"
				aria-label={
					"Preview " +
					game.title +
					(game.status === "coming_soon" ? ", coming soon" : "")
				}
				aria-pressed={selected}
				aria-controls="oa-preview"
				onClick={onSelect}
			>
				<img src={game.thumbnail} alt="" width="120" height="120" />
				<span>
					{game.title}
					{game.status === "coming_soon" && (
						<small>Coming soon</small>
					)}
				</span>
				<ChevronRight aria-hidden="true" />
			</button>
			<button
				type="button"
				className="oa-save"
				aria-label={`${saved ? "Remove" : "Save"} ${game.title} favourite`}
				aria-pressed={saved}
				onClick={onSave}
			>
				<Heart
					size={17}
					fill={saved ? "currentColor" : "none"}
					aria-hidden="true"
				/>
			</button>
		</div>
	);
}
