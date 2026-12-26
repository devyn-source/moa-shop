import { notFound } from "next/navigation";
import { developments } from "@/lib/development-styles";
import SampleViewer from "./SampleViewer";

export const metadata = { title: "Style preview · MOA Shop", robots: { index: false } };

export default async function PreviewPage({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ colour?: string }>;
}) {
  if (process.env.EXPRESS_SANDBOX !== "1") notFound();
  const { slug } = await params;
  const style = developments.find(x => x.slug === slug);
  if (!style) notFound();
  const { colour } = await searchParams;
  const initial = style.colours.findIndex(([, hex]) => hex.slice(1) === colour);
  return <SampleViewer key={slug} style={style} initial={Math.max(0, initial)} />;
}
