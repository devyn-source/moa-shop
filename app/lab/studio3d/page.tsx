// Local lab for the 3D stage. Not available in production.
import { notFound } from "next/navigation";
import Lab from "./Lab";
export const metadata = { robots: { index: false } };
export default function Page() { if (process.env.NODE_ENV === "production") notFound(); return <Lab />; }
