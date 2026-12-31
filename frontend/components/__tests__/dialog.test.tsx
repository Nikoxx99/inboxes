import React, { useState } from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { Dialog, DialogContent } from "../ui/dialog";

describe("Dialog", () => {
  afterEach(() => {
    cleanup();
    document.body.style.overflow = "";
  });

  it("does not steal focus when parent re-renders with a new onOpenChange callback", () => {
    function Harness() {
      const [open, setOpen] = useState(true);
      const [count, setCount] = useState(0);
      return (
        <div>
          <button onClick={() => setCount((c) => c + 1)}>Rerender ({count})</button>
          <Dialog open={open} onOpenChange={(v) => setOpen(v)}>
            <DialogContent>
              <button>First</button>
              <input aria-label="Name" />
            </DialogContent>
          </Dialog>
        </div>
      );
    }

    render(<Harness />);
    const input = screen.getByLabelText("Name");
    input.focus();
    expect(document.activeElement).toBe(input);

    fireEvent.click(screen.getByText(/Rerender/));
    expect(document.activeElement).toBe(input);
  });

  it("restores body overflow when nested dialogs close out of order", () => {
    document.body.style.overflow = "auto";
    const { rerender } = render(
      <>
        <Dialog open={true} onOpenChange={() => {}}>
          <DialogContent>First</DialogContent>
        </Dialog>
        <Dialog open={true} onOpenChange={() => {}}>
          <DialogContent>Second</DialogContent>
        </Dialog>
      </>
    );
    expect(document.body.style.overflow).toBe("hidden");

    // Close first while second is still open
    rerender(
      <>
        <Dialog open={false} onOpenChange={() => {}}>
          <DialogContent>First</DialogContent>
        </Dialog>
        <Dialog open={true} onOpenChange={() => {}}>
          <DialogContent>Second</DialogContent>
        </Dialog>
      </>
    );
    expect(document.body.style.overflow).toBe("hidden");

    // Now close second — body overflow must return to "auto", not stay "hidden"
    rerender(
      <>
        <Dialog open={false} onOpenChange={() => {}}>
          <DialogContent>First</DialogContent>
        </Dialog>
        <Dialog open={false} onOpenChange={() => {}}>
          <DialogContent>Second</DialogContent>
        </Dialog>
      </>
    );
    expect(document.body.style.overflow).toBe("auto");
  });
});
