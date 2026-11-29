import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Warwick Attendance Buddy",
    short_name: "WABuddy",
    description:
      "Mobile-first lecture attendance tracker with friend and global leaderboards for the University of Warwick.",
    start_url: "/",
    display: "standalone",
    background_color: "#09080f",
    theme_color: "#5b21b6",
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
