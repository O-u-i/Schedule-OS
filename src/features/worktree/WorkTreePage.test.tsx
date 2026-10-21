import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "../projects/domain";
import type { WorkTreeGraph } from "./types";
const state = vi.hoisted(() => ({ projectId: undefined as string | undefined, navigate: vi.fn(), load: vi.fn(), deleteNode: vi.fn(), createNode: vi.fn() }));
vi.mock("react-router-dom", () => ({ useParams: () => ({projectId: state.projectId}), useNavigate: () => state.navigate, useBlocker: () => ({state:"unblocked"}) }));
vi.mock("@xyflow/react", () => ({ ReactFlowProvider: ({children}:{children:React.ReactNode}) => children }));
vi.mock("../projects/useProjects", () => ({ useProjects: () => ({ projects:[{id:"a", name:"项目 A", currentProgress:0}], loading:false, reload:vi.fn() }) }));
vi.mock("./useProjectFolders", () => ({ useProjectFolders: () => ({catalog:{folders:[],memberships:[]},graphs:{},loading:false,reload:vi.fn()}) }));
vi.mock("../../infrastructure/events/dataChangeBus", () => ({subscribeDataChanged: async () => () => undefined}));
vi.mock("../projects/projectService", () => ({projectService:{get:vi.fn()}}));
vi.mock("./workTreeService", () => ({workTreeService:state}));
vi.mock("./components/WorkTreeSidebar", () => ({WorkTreeSidebar: () => <aside>项目列表</aside>}));
vi.mock("./components/WorkTreeCanvas", () => ({WorkTreeCanvas: (props:{onSelectNode:(id:string)=>void;onCreateNode:(x:number,y:number)=>void}) => <div><button onClick={()=>props.onSelectNode("n")}>选中合成节点</button><button onClick={()=>props.onCreateNode(0,0)}>合成新建</button></div>}));
vi.mock("./components/NodeDetailPanel", () => ({NodeDetailPanel: () => <aside>节点详情</aside>}));
import { WorkTreePage } from "./WorkTreePage";
const result = (id:string,locked=false) => ({project:{id,name:`项目 ${id.toUpperCase()}`,projectType:"long_term",currentProgress:0} as Project,graph:{tree:{id:`tree-${id}`,projectId:id,settings:{locked},viewportX:0,viewportY:0,zoom:1},nodes:[{id:"n",title:"合成节点",nodeType:"task",includeInProgress:true,status:"not_started"}],edges:[]} as unknown as WorkTreeGraph});
beforeEach(()=>{state.projectId=undefined;vi.clearAllMocks();state.load.mockImplementation(async(id:string)=>result(id));});
describe("project workspace route integrity",()=>{
 it("opens the project library without automatically selecting a project",async()=>{
   render(<WorkTreePage/>); await act(async()=>undefined);
   expect(state.navigate).not.toHaveBeenCalled();
   expect(screen.getByRole("heading",{name:"项目空间"})).toBeInTheDocument();
 });
 it("ignores a late result from the previously opened project",async()=>{
   let resolveA!:(value:ReturnType<typeof result>)=>void;
   state.projectId="a";state.load.mockImplementation((id:string)=>id==="a"?new Promise(resolve=>{resolveA=resolve;}):Promise.resolve(result(id)));
   const {rerender}=render(<WorkTreePage/>);
   state.projectId="b";rerender(<WorkTreePage/>);
   await screen.findByRole("heading",{name:"项目 B"});
   await act(async()=>resolveA(result("a")));
   expect(screen.getByRole("heading",{name:"项目 B"})).toBeInTheDocument();
   expect(screen.queryByRole("heading",{name:"项目 A"})).not.toBeInTheDocument();
 });
 it("rejects keyboard and callback structural edits while layout is locked",async()=>{
   state.projectId="a";state.load.mockResolvedValue(result("a",true));render(<WorkTreePage/>);
   await screen.findByRole("heading",{name:"项目 A"});
   fireEvent.click(screen.getByRole("button",{name:"选中合成节点"}));
   fireEvent.keyDown(window,{key:"Delete"});fireEvent.click(screen.getByRole("button",{name:"合成新建"}));
   await waitFor(()=>expect(state.deleteNode).not.toHaveBeenCalled());
   expect(state.createNode).not.toHaveBeenCalled();
 });
});
