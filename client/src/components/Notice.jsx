export function ErrorNote({ children }) {
  if (!children) return null;
  return (
    <p role="alert" className="border-l-4 border-bad bg-sheet px-3 py-2 text-sm text-bad my-3">{children}</p>
  );
}

export function Empty({ title, children }) {
  return (
    <div className="border-2 border-dashed border-rule px-6 py-10 text-center">
      <p className="font-display text-lg font-semibold">{title}</p>
      <p className="text-steel mt-1">{children}</p>
    </div>
  );
}
