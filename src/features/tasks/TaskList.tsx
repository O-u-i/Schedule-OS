import type { Task } from "./domain";
import { TaskCard } from "./TaskCard";
import { EmptyState } from "../../shared/components/Feedback";

interface TaskListProps {
  tasks: Task[];
  emptyTitle: string;
  emptyDescription: string;
  onEdit: (task: Task) => void;
  onComplete: (task: Task) => void;
  onDelete: (task: Task) => void;
  showDate?: boolean;
}

export function TaskList({
  tasks,
  emptyTitle,
  emptyDescription,
  ...actions
}: TaskListProps) {
  if (tasks.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }
  return (
    <div className="task-list">
      {tasks.map((task) => (
        <TaskCard key={task.id} task={task} {...actions} />
      ))}
    </div>
  );
}

