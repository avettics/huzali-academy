import "@fontsource-variable/manrope/wght.css";
import "@fontsource/playfair-display/500.css";
import "../../app/globals.css";

// next/font supplies these variables in the app; the harness uses the same fonts from local packages.
document.documentElement.style.setProperty("--font-manrope", '"Manrope Variable", sans-serif');
document.documentElement.style.setProperty("--font-playfair", '"Playfair Display", serif');
document.documentElement.lang = "en-KE";
document.body.className = "min-h-svh bg-background text-foreground font-sans antialiased";

import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => cleanup());
