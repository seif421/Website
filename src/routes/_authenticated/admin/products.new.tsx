import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { SlidersHorizontal, Zap } from "lucide-react";
import { PageShell } from "@/components/admin/page-shell";
import { ProductEditor } from "@/components/admin/product-editor";
import { QuickAddProduct } from "@/components/admin/quick-add-product";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/admin/products/new")({
  component: NewProductPage,
});

function NewProductPage() {
  const [fullMode, setFullMode] = useState(false);

  return (
    <PageShell
      title="New product"
      description={
        fullMode
          ? "Full editor with all fields, SEO, attributes, and shipping."
          : "Fast single-page form built for Dropzawy products."
      }
      breadcrumbs={[
        { label: "Admin", to: "/admin" },
        { label: "Products", to: "/admin/products" },
        { label: "New" },
      ]}
      actions={
        <Button variant="outline" onClick={() => setFullMode((v) => !v)}>
          {fullMode ? (
            <>
              <Zap className="size-4" /> Quick add
            </>
          ) : (
            <>
              <SlidersHorizontal className="size-4" /> Full editor
            </>
          )}
        </Button>
      }
    >
      {fullMode ? <ProductEditor /> : <QuickAddProduct />}
    </PageShell>
  );
}
