export interface GoogleListLocation {
  name: string;
  address?: string;
  lat?: number;
  lng?: number;
  description?: string;
}

/**
 * Generates a direct Google Maps multi-stop navigation & custom list URL.
 */
export function buildGoogleMapsRouteUrl(
  locations: GoogleListLocation[],
  cityName: string = ""
): string {
  if (!locations || locations.length === 0) return "https://www.google.com/maps";

  const getCleanQuery = (loc: GoogleListLocation) => {
    if (loc.address) return loc.address;
    return `${loc.name}, ${cityName}`.trim();
  };

  if (locations.length === 1) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(getCleanQuery(locations[0]))}`;
  }

  const segment = locations.slice(0, 10);
  const origin = encodeURIComponent(getCleanQuery(segment[0]));
  const destination = encodeURIComponent(getCleanQuery(segment[segment.length - 1]));
  const midPoints = segment.slice(1, -1);

  if (midPoints.length === 0) {
    return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&travelmode=walking`;
  }

  const waypoints = midPoints.map((m) => encodeURIComponent(getCleanQuery(m))).join("|");
  return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&waypoints=${waypoints}&travelmode=walking`;
}

/**
 * Downloads a standardized KML / XML file for map imports.
 */
export function downloadKmlFile(locations: GoogleListLocation[], listTitle: string) {
  const cleanTitle = (listTitle || "Gezi Listesi").replace(/[<>&'"]/g, "");

  const placemarks = locations
    .filter((loc) => loc.lat && loc.lng)
    .map(
      (loc, idx) => `
    <Placemark>
      <name>${idx + 1}. ${(loc.name || "").replace(/[<>&'"]/g, "")}</name>
      <description>${(loc.description || "").replace(/[<>&'"]/g, "")} - Adres: ${(loc.address || "").replace(/[<>&'"]/g, "")}</description>
      <Point>
        <coordinates>${loc.lng},${loc.lat},0</coordinates>
      </Point>
    </Placemark>`
    )
    .join("\n");

  const kmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${cleanTitle}</name>
    <description>Tatil Planlayıcısı tarafından oluşturulan gezi listesi.</description>
    ${placemarks}
  </Document>
</kml>`;

  const blob = new Blob([kmlContent], { type: "application/vnd.google-earth.kml+xml;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", `${cleanTitle.replace(/[^a-zA-Z0-9ığüşöçİĞÜŞÖÇ_ -]/g, "")}.kml`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
