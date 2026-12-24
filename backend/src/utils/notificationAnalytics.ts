export const calculateReadRate = (read: number, total: number): number => {
    if (total <= 0) return 0;
    return Math.round((read / total) * 1000) / 10;
};
