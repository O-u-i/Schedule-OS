import { render,screen,waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect,it,vi } from "vitest";
import { EdgeEditor } from "./EdgeEditor";
import type { WorkEdge } from "../types";
it("preserves an unsaved edge label across refresh and reports failed saves",async()=>{
 const user=userEvent.setup(),edge={id:"e",relationType:"sequence",label:""} as WorkEdge;
 const onSave=vi.fn().mockRejectedValue(new Error("合成关系保存失败"));
 const {rerender}=render(<EdgeEditor edge={edge} onSave={onSave} onDelete={vi.fn()}/>);
 await user.type(screen.getByRole("textbox",{name:"标签（可选）"}),"草稿关系");
 rerender(<EdgeEditor edge={{...edge,updatedAt:"now"}} onSave={onSave} onDelete={vi.fn()}/>);
 expect(screen.getByRole("textbox",{name:"标签（可选）"})).toHaveValue("草稿关系");
 await user.click(screen.getByRole("button",{name:"保存关系"}));
 await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("合成关系保存失败"));
});
