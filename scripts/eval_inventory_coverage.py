"""用虚构门店指令评测真实规划器，仅解析意图，不连接库存数据库。"""
from app.agent.provider import DeepSeekPlanner


def main():
    planner = DeepSeekPlanner(".local/deepseek-settings.json")
    catalog = {"today": "2026-12-07", "warehouses": ["一号库"], "models": [
        {"name": name, "aliases": []} for name in ("样例A", "样例A1")]}
    cases = [
        ("今天一号库入库样例A两台，再普通出库样例A1一台。",
         [("inventory_inbound", "样例A", 2), ("inventory_outbound", "样例A1", 1)]),
        ("今天一号库普通出库样例A1两台，样例A也普通出库一台。",
         [("inventory_outbound", "样例A1", 2), ("inventory_outbound", "样例A", 1)]),
    ]
    passed = True
    for text, expected in cases:
        plan, _ = planner.parse(text, catalog, [])
        actual = [(step["action"], step["model"], step["quantity"]) for step in plan["steps"]]
        print(text, "通过" if actual == expected else "失败", actual)
        passed &= actual == expected
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
