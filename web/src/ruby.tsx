import { useId } from "react";

/** Both scenes use the same outline, excluding the water in the source artwork. */
export function Ruby() {
  const outline = useId();
  return (
    <>
      <defs>
        <clipPath id={outline}>
          <path d="M100 14 C94 48 57 69 57 101 C57 126 76 145 100 145 C124 145 142 126 142 101 C142 69 106 48 100 14Z" />
        </clipPath>
      </defs>
      <image href="/ruby.jpg" width="200" height="200" clipPath={`url(#${outline})`} />
    </>
  );
}
