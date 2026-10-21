import { render,screen } from "@testing-library/react";
import { expect,it } from "vitest";
import { ProgressBar } from "./ProgressBar";
it("names actual project progress for assistive technology",()=>{
 render(<ProgressBar value={25} compact/>);
 expect(screen.getByRole("progressbar",{name:"当前实际进度"})).toHaveAttribute("aria-valuenow","25");
});
