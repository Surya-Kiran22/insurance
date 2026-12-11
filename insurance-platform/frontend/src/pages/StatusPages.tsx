import { Link } from "react-router-dom";

function Status({ code, title, text }: { code: string; title: string; text: string }) {
  return (
    <div className="center">
      <h1>{code}</h1>
      <h2>{title}</h2>
      <p>{text}</p>
      <Link className="btn" to="/">Go to home</Link>
    </div>
  );
}

export const NotFound = () => <Status code="404" title="Page not found" text="The page you are looking for does not exist." />;
export const Forbidden = () => <Status code="403" title="Access denied" text="You do not have permission to view this page." />;
export const ServerError = () => <Status code="500" title="Server error" text="Something went wrong. Please try again in a moment." />;
