import { redirect } from "next/navigation";

// The catalog lives on the home page — /product without an id lands there
// instead of a bare 404.
export default function ProductIndexPage() {
  redirect("/");
}
