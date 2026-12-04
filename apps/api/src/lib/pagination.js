export const pageArgs = ({ page, pageSize }) => ({ skip: (page - 1) * pageSize, take: pageSize });
export const meta = ({ page, pageSize }, total) => ({ page, pageSize, total });
