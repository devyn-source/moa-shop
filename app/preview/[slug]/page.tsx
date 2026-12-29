import { notFound } from "next/navigation";
import { developments } from "@/lib/development-styles";
import { launchMode } from "@/lib/launch";
import { shopDay } from "@/lib/delivery";
import { inquiryStyles, requestedQuantity } from "@/lib/shop-offers";
import SampleViewer from "./SampleViewer";

function availableStyle(slug: string) {
  const priced = launchMode() && inquiryStyles.includes(slug);
  if (!priced && (launchMode() || process.env.EXPRESS_SANDBOX !== "1")) notFound();
  const style = developments.find(x => x.slug === slug);
  if (!style) notFound();
  return { style, priced };
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { style, priced } = availableStyle(slug);
  return {
    title: style.name + " | MOA Shop",
    description: style.description,
    alternates: { canonical: "/preview/" + slug },
    robots: { index: priced },
  };
}

export default async function PreviewPage({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ colour?: string; qty?: string; view?: string }>;
}) {
  const { slug } = await params;
  const { style, priced } = availableStyle(slug);
  const { colour, qty, view } = await searchParams;
  const side = view === "back" ? "back" : "front";
  const initial = style.colours.findIndex(([, hex]) => hex.slice(1) === colour);
  const run = priced ? requestedQuantity(qty) ?? 50 : undefined;
  return <SampleViewer key={[slug,initial,run,side].join("-")} style={style} initial={Math.max(0, initial)}
    initialSide={side} today={shopDay()} initialQuantity={run} />;
}
