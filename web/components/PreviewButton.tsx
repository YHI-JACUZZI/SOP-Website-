import Icon from "@/components/Icon";

// Starts a preview as "person:<id>" or "role:<id>".
export default function PreviewButton({ as, name, children = "Preview" }: { as: string; name: string; children?: React.ReactNode }) {
  return (
    <form action="/preview/start" method="post">
      <input type="hidden" name="as" value={as} />
      <button type="submit" aria-label={`Preview the site as ${name}`}
        className="press inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-[var(--radius-ctl)] border border-line px-4 text-sm font-semibold hover:border-accent hover:text-accent">
        <Icon name="eye" />{children}
      </button>
    </form>
  );
}
