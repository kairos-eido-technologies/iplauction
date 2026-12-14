import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Kairos IPL Auction",
    short_name: "Kairos IPL",
    description:
      "Private multiplayer IPL auction experience for friends — live bidding, chat, GIFs & AI cricket roasts.",
    start_url: "/",
    display: "standalone",
    background_color: "#060A1B",
    theme_color: "#F5B700",
    orientation: "portrait",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
