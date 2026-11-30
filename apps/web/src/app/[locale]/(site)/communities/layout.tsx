import { NamespaceBundles } from "~/modules/common/namespace-bundles";

/** Community pages read the `communities` strings in the browser (join, like, compose, comments). */
export default function CommunitiesLayout(props: {
  children: React.ReactNode;
}) {
  return (
    <NamespaceBundles namespaces={["communities"]}>
      {props.children}
    </NamespaceBundles>
  );
}
