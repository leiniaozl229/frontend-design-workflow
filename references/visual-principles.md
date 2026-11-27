# 项目视觉规范

本文件汇总网页视觉与版式设计的通用原则，供制定设计方案和审查页面实现时参考。每轮设计结合页面目标、内容特点、项目已有的设计系统和参考资料，选用相关原则，并将它们落实到布局、组件和视觉验收中。

## 色彩

- **配色关系**应有明确依据。主色、辅助色和局部变化相互呼应，共同形成统一的视觉风格。
- 判断**感知对比**时，综合考虑明暗、饱和度和周围色彩。让必要的区别清晰可辨，并与页面的主次关系协调。
- 分配**色彩权重**时，同时考虑颜色的强度和覆盖面积。集中强调少数重点，避免多个区域争夺注意力。
- 保持**色彩语义**稳定。相同颜色提示表达相同含义，让读者能将在一处形成的理解用于其他位置。
- 呈现重要信息时兼顾**色觉差异**。用文字、图标或形状提供额外线索，让读者在难以辨色时仍能识别关键状态和差异。

**参考资料** [NN/g《视觉层级》](https://www.nngroup.com/articles/visual-hierarchy-ux-definition/) · [IBM Carbon《色彩》](https://www.carbondesignsystem.com/building-blocks/foundations/color/overview) · [W3C《色彩的使用》](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)

## 字体与排印

- 选择字体时优先考虑**字形辨识度**。确保字形清楚、易混淆的字符能够区分，同时兼顾持续阅读的舒适度。
- **字体搭配**应兼顾字形结构和视觉气质。选择不同风格时，让差异承担具体作用，例如区分标题与正文，并保持整体协调。
- 用**字号与字重**共同表达主次。不同层级之间保持有规律的变化，避免字号与字重给出相互冲突的提示。
- 协调**字间距与行距**。为读者辨认字符、连续阅读和从一行移到下一行留出足够空间。
- **对齐与换行**应顺应阅读方向和语义停顿。对齐关系清楚，断行自然，读者更容易找到下一行的起点。

**参考资料** [USWDS《字体与排印》](https://designsystem.digital.gov/components/typography/) · [IBM Design Language《排印基础》](https://www.ibm.com/design/language/typography/type-basics/) · [IBM Carbon《字体》](https://www.carbondesignsystem.com/building-blocks/foundations/typography/overview)

## 布局与构图

- 根据内容之间的关系**组织页面结构**。让每个区块的归属清楚，局部的安排也能说明整体结构。
- 为边缘、列和基线建立共同的**对齐参照**。需要打破对齐时，让偏移承担明确的构图作用。
- 通过位置和空间表达**分组关系**。相关内容在视觉上聚合，各组之间有足够清楚的区分。
- 用尺度、疏密和色彩调整**视觉平衡**。对称与非对称布局都需要兼顾局部的视觉重量和整体重心。
- 按内容顺序组织**阅读路径**。利用位置、方向和留白引导视线向前，让停顿与转移发生在合适的位置。

**参考资料** [IBM Design Language《布局概述》](https://www.ibm.com/design/language/layout/overview/) · [NN/g《共同区域原则》](https://www.nngroup.com/articles/common-region/) · [NN/g《视觉设计原则》](https://www.nngroup.com/articles/principles-visual-design/)

## 视觉层级

- 根据**信息优先级**分配视觉权重，让读者先看到最重要的信息，并能顺势找到后续内容。
- 拉开不同层级之间的**视觉差异**，同时维持信息之间的联系。差异应足以区分主次，整体仍有连贯性。
- **同级内容**采用相近的视觉权重，避免无意的样式差异暗示不存在的等级。
- 让尺寸、色彩、位置和间距**共同表达同一优先顺序**。各项视觉线索应彼此配合。
- **有选择地强调**重点。让次要内容保留足够的辨识度，并给主要信息留出视觉空间。

**参考资料** [NN/g《视觉层级》](https://www.nngroup.com/articles/visual-hierarchy-ux-definition/) · [NN/g《视觉设计原则》](https://www.nngroup.com/articles/principles-visual-design/)

## 留白与密度

- 用**间距**体现内容的关联程度。联系紧密的元素放得更近，不同分组留出更大的间隔。
- 根据内容复杂度、阅读节奏和表达目的**分配密度**。需要快速比较的内容可以紧凑排列，需要停顿的区域可以留出更多空间。
- 为辨认、停顿和转移视线留出**阅读空间**。协调文字、图像和控件之间的距离，减少拥挤感。
- 让**局部间隙与整体留白**相互协调。分隔后的内容仍应有清楚的归属，空白的分布也会影响页面重心和阅读节奏。

**参考资料** [NN/g《接近原则》](https://www.nngroup.com/articles/gestalt-proximity/) · [IBM Design Language《布局方法》](https://www.ibm.com/design/language/layout/tips-and-techniques/)

## 比例与节奏

- 用**相对尺度**表达关系。尺寸差异应对应内容的主次或强弱，让读者能从比较中理解这些关系。
- 判断**整体比例**时，同时考虑局部所占的空间、页面整体尺寸以及周围内容的体量。
- 通过**有规律的重复**建立秩序。重复使用相同或成比例的尺寸和间距，让读者对接下来的布局形成稳定预期。
- 在同一套比例和间距规则下**安排变化**，根据表达需要调整疏密和强弱，形成自然起伏。
- 注意相邻区块的**衔接过渡**。让尺度、密度和间距平稳变化，在需要明确强调时有意拉开差异。

**参考资料** [IBM Carbon《网格与空间关系》](https://www.carbondesignsystem.com/building-blocks/foundations/2x-grid/overview) · [IBM Design Language《布局方法》](https://www.ibm.com/design/language/layout/tips-and-techniques/)

## 一致性

- 保持**语义一致**。相同含义使用相同的视觉表达，让读者能够延续已建立的理解。
- 保持**规则一致**。相似关系采用相似的组织方式，让色彩、排印、间距和比例之间相互协调。
- 保持**风格一致**。让不同视觉手段的表现强度与气质相容，使各部分仍能被识别为同一套设计。
- 为**例外**明确理由和适用范围。有目的的偏离应与整体设计协调，同类例外也应遵循可理解的规则。

**参考资料** [NN/g《相似原则》](https://www.nngroup.com/articles/gestalt-similarity/) · [IBM Carbon《色彩》](https://www.carbondesignsystem.com/building-blocks/foundations/color/overview) · [IBM Design Language《布局概述》](https://www.ibm.com/design/language/layout/overview/)

## 适应性

- 按**可用空间**调整布局、比例和密度，让内容在不同视口下保持完整，区块之间的关系仍然清晰。
- 容纳**字号与文字间距**的调整。调整后，内容仍应清楚可读，阅读顺序连贯，文字和控件有足够空间。
- 考虑**视觉能力与显示条件**的差异。让颜色、文字、形状等线索相互补充，使关键信息在不同条件下仍能被辨认。
- **重排内容**时保留主次关系、信息分组和必要的阅读顺序，使不同布局仍能传达相同的信息。

**参考资料** [W3C《重排》](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) · [W3C《文字间距》](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html) · [W3C《色彩的使用》](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)
