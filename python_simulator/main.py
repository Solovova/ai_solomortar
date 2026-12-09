"""Entry point for СКВ «Грім-120» — Python 3D 120mm Mortar Simulator."""

from mortar_sim.fire_control import TRAINING_TARGETS
from mortar_sim.scene_3d import MortarPandaScene
from mortar_sim.ui_tk import CalculatorAppWindow


def main() -> None:
    scene = MortarPandaScene(
        targets=TRAINING_TARGETS,
        initial_target=TRAINING_TARGETS[0],
    )
    app = CalculatorAppWindow(scene)
    app.run()


if __name__ == "__main__":
    main()
