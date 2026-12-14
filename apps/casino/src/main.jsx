import "./originals/theme.css";
import React from "react";
import { createRoot } from "react-dom/client";
import { Arcade } from "./originals/Arcade.tsx";
import "./originals/arcade.css";
import "./originals/atmosphere.css";

createRoot(document.getElementById("root")).render(
	<React.StrictMode>
		<Arcade />
	</React.StrictMode>,
);
