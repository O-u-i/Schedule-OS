import { render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { GlideSelect } from "./GlideSelect";

const options = [
  { value: "unseen", label: "未审查" },
  { value: "referenced", label: "已审查" },
  { value: "not_referenced", label: "未通过" }
];

describe("GlideSelect", () => {
  it("associates a label with the visible trigger", async () => {
    const user = userEvent.setup();
    render(<><label htmlFor="month-picker">月份</label><GlideSelect id="month-picker" options={[{ value: "10", label: "十月" }]} /></>);
    await user.click(screen.getByText("月份"));
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  it("opens as a listbox, selects by pointer and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn((event: React.ChangeEvent<HTMLSelectElement>) => event.target.value);
    render(<GlideSelect ariaLabel="项目审查状态" options={options} value="unseen" onChange={onChange} />);
    const trigger = screen.getByRole("combobox", { name: "项目审查状态" });

    await user.click(trigger);
    const listbox = screen.getByRole("listbox", { name: "项目审查状态" });
    expect(within(listbox).getAllByRole("option")).toHaveLength(3);
    await user.click(within(listbox).getByRole("option", { name: "已审查" }));

    expect(onChange.mock.results[0].value).toBe("referenced");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("supports keyboard navigation, Home/End, selection and Escape", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn((event: React.ChangeEvent<HTMLSelectElement>) => event.target.value);
    render(<GlideSelect ariaLabel="项目审查状态" options={options} value="unseen" onChange={onChange} />);
    const trigger = screen.getByRole("combobox", { name: "项目审查状态" });

    trigger.focus();
    await user.keyboard("{ArrowDown}");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{End}");
    expect(trigger).toHaveAttribute("aria-activedescendant");
    await user.keyboard("{Enter}");
    expect(onChange.mock.results[0].value).toBe("not_referenced");
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    await user.keyboard("{ArrowDown}{Escape}");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("submits its selected value and keeps required validation on the native form control", async () => {
    const user = userEvent.setup();
    const submit = vi.fn((event: React.FormEvent<HTMLFormElement>) => event.preventDefault());
    function Form() {
      const [value, setValue] = useState("");
      return <form onSubmit={submit}><GlideSelect ariaLabel="项目" name="project_id" required options={[{ value: "", label: "选择项目", disabled: true }, { value: "p-1", label: "项目一" }]} value={value} onChange={(event) => setValue(event.target.value)} /><button type="submit">提交</button></form>;
    }
    render(<Form />);

    const native = document.querySelector<HTMLSelectElement>('select[name="project_id"]')!;
    expect(native).toBeRequired();
    expect(new FormData(native.form!).get("project_id")).toBe("");
    const trigger = screen.getByRole("combobox", { name: "项目" });
    expect(trigger).toHaveTextContent("选择项目");
    expect(trigger).not.toHaveTextContent("项目一");
    await user.click(trigger);
    expect(screen.getByRole("option", { name: "选择项目" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("option", { name: "选择项目" })).toHaveAttribute("aria-selected", "false");
    await user.click(screen.getByRole("option", { name: "项目一" }));
    expect(new FormData(native.form!).get("project_id")).toBe("p-1");
  });

  it("does not open or submit a disabled select", async () => {
    const user = userEvent.setup();
    render(<form><GlideSelect ariaLabel="锁定字段" name="locked" value="one" disabled options={[{ value: "one", label: "一" }]} /><button>提交</button></form>);
    const trigger = screen.getByRole("combobox", { name: "锁定字段" });
    expect(trigger).toBeDisabled();
    expect(document.querySelector<HTMLSelectElement>('select[name="locked"]')).toBeDisabled();
    await user.click(trigger);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});
