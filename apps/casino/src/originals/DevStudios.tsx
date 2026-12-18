import { useEffect, useRef, useState } from "react";
import ProviderGame from "../ProviderGame.jsx";
import { StudioLibrary } from "./StudioLibrary";
import { studioById, studioCategories, studioGames } from "./studioCatalog";

export default function DevStudios({
	path,
	navigate,
	favourites,
	onSave,
}: {
	path: string;
	navigate: (path: string) => void;
	favourites: readonly string[];
	onSave: (id: string) => void;
}) {
	const [returnPath, setReturnPath] = useState("");
	const opener = useRef<HTMLElement | null>(null);
	const playing = path.startsWith("/games/studio/");
	const studio = playing
		? studioById.get(path.split("/").at(-1) ?? "")
		: undefined;
	const libraryPath = playing ? returnPath : path;
	const category = libraryPath.startsWith("/games/category/")
		? studioCategories.find(
				(item) => item.id === libraryPath.split("/").at(-1),
			)
		: undefined;

	useEffect(() => {
		if (!playing) opener.current?.focus();
	}, [playing]);

	return (
		<>
			{/* Preserve filters and pagination while the selected player is open. */}
			{libraryPath && (
				<div hidden={playing}>
					<StudioLibrary
						key={libraryPath}
						games={studioGames}
						initialCategory={category?.id}
						favourites={favourites}
						onSave={onSave}
						onLaunch={(game) => {
							opener.current =
								document.activeElement as HTMLElement | null;
							setReturnPath(path);
							navigate(game.route);
						}}
					/>
				</div>
			)}
			{playing &&
				(studio?.status === "available" ? (
					<ProviderGame
						key={studio.id}
						game={{ id: studio.id, name: studio.title }}
						onClose={() => navigate(returnPath || "/dev/studios")}
					/>
				) : (
					<section>
						<h1>{studio?.title ?? "Game not found"}</h1>
						<a href="/dev/studios">Back to studio demos</a>
					</section>
				))}
		</>
	);
}
