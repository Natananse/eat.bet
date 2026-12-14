import "./originals/theme.css";
import React from "react";
import { createRoot } from "react-dom/client";
import { RoundFeedback } from "./originals/RoundFeedback.tsx";
import { Arcade } from "./originals/Arcade.tsx";
import "./originals/arcade.css";
import "./originals/atmosphere.css";

createRoot(document.getElementById("root")).render(
	<React.StrictMode>
		<Arcade />
		<RoundFeedback />
	</React.StrictMode>,
);
