import { Link } from "react-router";
import { Mark } from "../components/ui";

export function NotFoundPage() {
  return (
    <div className="grid min-h-full place-items-center bg-ground px-4 text-center">
      <div className="flex flex-col items-center">
        <Mark size={40} className="text-soft" />
        <h1 className="h-app mt-5">Page not found</h1>
        <p className="mt-2 text-soft">That page doesn't exist or has moved.</p>
        <div className="mt-6 flex gap-2">
          <Link to="/app/map" className="btn-primary">
            Open the live map
          </Link>
          <Link to="/" className="btn-ghost">
            Home
          </Link>
        </div>
      </div>
    </div>
  );
}
