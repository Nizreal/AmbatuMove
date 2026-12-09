export function duration(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  return (
    [
      [Math.floor(total / 3600), "jam"],
      [Math.floor((total % 3600) / 60), "menit"],
      [total % 60, "detik"],
    ]
      .filter(([n]) => n !== 0)
      .map(([n, u]) => n + " " + u)
      .join(" ") || "0 detik"
  );
}
