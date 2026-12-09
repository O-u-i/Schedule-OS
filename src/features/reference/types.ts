export interface ReferenceStage {
  id: string;
  title: string;
  outcome: string;
  time: string;
  description: string;
  content: string;
  archived: boolean;
  actions: string[];
}

export interface ReferenceProject {
  id: string;
  title: string;
  outcome: string;
  time: string;
  description: string;
  content: string;
  archived: boolean;
  stages: ReferenceStage[];
}

export interface ReferenceTheme {
  id: string;
  title: string;
  color: string | null;
  outcome: string;
  time: string;
  description: string;
  content: string;
  archived: boolean;
  projects: ReferenceProject[];
}

export interface ReferenceOutlineDocument {
  version: string;
  generated_at: string;
  themes: ReferenceTheme[];
}

export interface ReferenceScheduleItem {
  id: string;
  theme_id: string;
  project_id: string;
  stage_id: string;
  start: string | null;
  end: string | null;
}

export interface ReferenceSchedulePackage {
  version: 1;
  outline_version: string;
  generated_at: string;
  outline: ReferenceOutlineDocument;
  items: ReferenceScheduleItem[];
  focus: string[];
}

export interface ReferenceResponse {
  document: ReferenceOutlineDocument | null;
  schedule: ReferenceSchedulePackage | null;
  error: string | null;
  source_id: string | null;
  snapshot_only?: boolean;
}
