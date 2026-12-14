import type { Html } from './html.ts';
import type { Tab } from './layout.ts';

// What a screen hands the layout: its body plus where it sits in the app.
export interface PageResult {
  title: string;
  body: Html;
  tab?: Tab;
  foot?: Html;
  back?: string;
}
