export interface Problem_info {
    title_ko: string | null;
    level: number | null;
    problem_num: number;
}

export interface Local_problem_info {
    problem_num: number;
    title_ko: string;
    tier_label: string | null;
}
