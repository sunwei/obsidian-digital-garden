export type DataTableColumn = {
	id: string;
	label: string;
	align?: 'left' | 'right' | 'center';
	width?: string;
};

export type DataTableCell = {
	text: string;
	title?: string;
	href?: string;
};
