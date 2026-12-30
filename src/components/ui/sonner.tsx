import { CircleCheck, CircleX, Info, TriangleAlert, X } from "lucide-react";
import { useTheme } from "next-themes";
import { Toaster as Sonner, type ToasterProps } from "sonner";

function Toaster(props: ToasterProps) {
  const { theme = "system" } = useTheme();

  return (
    <div
      onPointerDown={(event) => {
        // Jangan anggap penutupan toast sebagai klik di luar panel atau dialog.
        if (
          event.target instanceof Element &&
          event.target.closest("[data-close-button]")
        ) {
          event.stopPropagation();
          event.preventDefault();
        }
      }}
    >
      <Sonner
        theme={theme as ToasterProps["theme"]}
        className="toaster"
        containerAriaLabel="Notifikasi"
        duration={5000}
        closeButton
        icons={{
          success: (
            <CircleCheck aria-hidden size={18} className="text-positive" />
          ),
          error: <CircleX aria-hidden size={18} className="text-destructive" />,
          warning: (
            <TriangleAlert aria-hidden size={18} className="text-warning" />
          ),
          info: <Info aria-hidden size={18} className="text-primary" />,
          close: <X aria-hidden size={16} />,
        }}
        toastOptions={{
          unstyled: true,
          closeButtonAriaLabel: "Tutup notifikasi",
          classNames: {
            toast:
              "glass-popup grid w-full grid-cols-[18px_minmax(0,1fr)_44px] items-start gap-x-2.5 rounded-xl bg-popover py-3.5 pl-4 pr-1 text-sm text-popover-foreground",
            icon: "col-start-1 row-start-1 mt-px",
            content: "col-start-2 row-start-1 min-w-0 [overflow-wrap:anywhere]",
            title: "font-medium leading-5",
            description: "mt-1 text-muted-foreground leading-5",
            closeButton:
              "col-start-3 row-start-1 -my-3 grid size-11 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-control-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
            actionButton:
              "col-start-2 col-end-4 mt-2 min-h-10 justify-self-start rounded-lg bg-raised px-3 font-medium text-link hover:bg-control-hover focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11",
          },
        }}
        mobileOffset={{
          bottom: "calc(1rem + env(safe-area-inset-bottom))",
          left: "1rem",
          right: "1rem",
        }}
        {...props}
      />
    </div>
  );
}

export { Toaster };
