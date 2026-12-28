// Unduh grafik chat sebagai PNG atau CSV, sepenuhnya di browser.
import type { ChartSpec } from "@shared/schemas/chart";

/** Nama file aman dari judul grafik. */
export function chartFileName(title: string, extension: string): string {
  const slug = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{Letter}\p{Number}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "grafik"}.${extension}`;
}

function csvCell(value: string): string {
  // Cegah formula injection saat dibuka di Excel/Sheets.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** CSV (UTF-8 dengan BOM supaya Excel membaca huruf Indonesia dengan benar). */
export function chartToCsv(spec: ChartSpec): string {
  const header = ["Kategori", ...spec.series.map((s) => s.name)];
  const rows = spec.categories.map((category, index) => [
    category,
    ...spec.series.map((s) => {
      const value = s.values[index];
      return value === null || value === undefined ? "" : String(value);
    }),
  ]);
  return `﻿${[header, ...rows]
    .map((row) => row.map(csvCell).join(","))
    .join("\r\n")}\r\n`;
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const STYLE_PROPS = [
  "fill",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "opacity",
  "fill-opacity",
  "stroke-opacity",
  "font-family",
  "font-size",
  "font-weight",
] as const;

/** Satu baris legenda di PNG (warna sudah berupa nilai CSS terhitung). */
export type PngLegendItem = {
  label: string;
  color: string;
  detail?: string;
  dash?: string;
};

/**
 * PNG dari SVG grafik. Warna grafik memakai CSS variable yang tidak ikut
 * saat SVG dijadikan gambar, jadi gaya terhitung setiap elemen disalin ke
 * salinan SVG lebih dulu.
 */
export async function svgToPng(
  svg: SVGSVGElement,
  options: {
    title: string;
    background: string;
    foreground: string;
    /** Legenda digambar di bawah grafik supaya PNG bisa dibaca sendiri. */
    legend?: PngLegendItem[];
  },
): Promise<Blob> {
  const { width, height } = svg.getBoundingClientRect();
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const originals = [svg, ...svg.querySelectorAll("*")];
  const copies = [clone, ...clone.querySelectorAll("*")];
  originals.forEach((element, index) => {
    const copy = copies[index];
    if (!(copy instanceof Element)) return;
    const computed = getComputedStyle(element);
    for (const prop of STYLE_PROPS) {
      copy.setAttribute(prop, computed.getPropertyValue(prop));
    }
  });
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");

  const markup = new XMLSerializer().serializeToString(clone);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  await image.decode();

  const scale = 2;
  const header = 40;
  const legend = options.legend ?? [];
  const legendRow = 22;
  const footer = legend.length > 0 ? legend.length * legendRow + 12 : 0;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil((height + header + footer) * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas tidak tersedia.");
  context.scale(scale, scale);
  context.fillStyle = options.background;
  context.fillRect(0, 0, width, height + header + footer);
  context.fillStyle = options.foreground;
  context.font = "600 15px Urbanist, system-ui, sans-serif";
  context.fillText(options.title, 12, 26, width - 24);
  context.drawImage(image, 0, header, width, height);
  context.font = "13px Urbanist, system-ui, sans-serif";
  legend.forEach((item, index) => {
    const y = height + header + 8 + index * legendRow;
    if (item.dash) {
      context.strokeStyle = item.color;
      context.lineWidth = 2;
      context.setLineDash(
        item.dash === "none" ? [] : item.dash.split(" ").map(Number),
      );
      context.beginPath();
      context.moveTo(12, y + 9);
      context.lineTo(36, y + 9);
      context.stroke();
    } else {
      context.fillStyle = item.color;
      context.fillRect(12, y + 4, 10, 10);
    }
    context.fillStyle = options.foreground;
    context.fillText(
      item.detail ? `${item.label}  ${item.detail}` : item.label,
      item.dash ? 42 : 30,
      y + 13,
      width - (item.dash ? 54 : 42),
    );
  });

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("PNG gagal dibuat."))),
      "image/png",
    );
  });
}
