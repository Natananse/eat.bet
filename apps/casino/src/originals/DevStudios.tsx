import ProviderGame from "../ProviderGame.jsx";
import { StudioLibrary } from "./StudioLibrary";
import { studioById, studioCategories, studioGames } from "./studioCatalog";
import { VirtualFootball } from "./VirtualFootball";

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
	if (path.startsWith("/games/studio/")) {
		const studio = studioById.get(path.split("/").at(-1) ?? "");
		if (studio?.status === "available")
			return (
				<ProviderGame
					key={studio.id}
					game={{ id: studio.id, name: studio.title }}
					onClose={() => navigate("/dev/studios")}
				/>
			);
		return (
			<section>
				<h1>{studio?.title ?? "Game not found"}</h1>
				<a href="/dev/studios">Back to studio demos</a>
			</section>
		);
	}
	const category = path.startsWith("/games/category/")
		? studioCategories.find((item) => item.id === path.split("/").at(-1))
		: undefined;
	return (
		<>
			{path === "/dev/studios" && <VirtualFootball />}
			<StudioLibrary
				key={path}
				games={studioGames}
				initialCategory={category?.id}
				favourites={favourites}
				onSave={onSave}
				onLaunch={(game) => navigate(game.route)}
			/>
		</>
	);
}
