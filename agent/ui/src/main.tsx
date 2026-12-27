import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./tokens.css";
import "./base.css";
import "../../../extension/src/ui/dam/dam.css";
import "./app.css";
import "./windows.css";
import { HudApp } from "./hud/HudApp";
import { MainApp } from "./main/MainApp";
import { WarningApp } from "./warning/WarningApp";

// One bundle, three windows: the window's URL hash says which one this is.
const hash = window.location.hash;
const Root = hash.startsWith("#/warning") ? WarningApp : hash.startsWith("#/toast") || hash.startsWith("#/hud") ? HudApp : MainApp;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
