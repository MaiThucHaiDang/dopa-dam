// The phone makers that stop background apps in their own way, and the steps the user takes by hand.
package com.dang.dopadam.logic

enum class PhoneBrand(val label: String, val names: Set<String>) {
    XIAOMI("Xiaomi", setOf("xiaomi", "redmi", "poco")),
    SAMSUNG("Samsung", setOf("samsung")),
    OPPO("Oppo / Realme / OnePlus", setOf("oppo", "realme", "oneplus")),
    VIVO("Vivo / iQOO", setOf("vivo", "iqoo")),
    HUAWEI("Huawei / Honor", setOf("huawei", "honor")),
    OTHER("", emptySet()),
}

/** From Build.MANUFACTURER and Build.BRAND. */
fun detectBrand(manufacturer: String, brand: String): PhoneBrand {
    val names = listOf(manufacturer.trim().lowercase(), brand.trim().lowercase())
    return PhoneBrand.entries.firstOrNull { b -> names.any { it in b.names } } ?: PhoneBrand.OTHER
}

/** `key` stores the user's tick. */
data class BrandStep(val key: String, val title: String, val detail: String)

private fun lockStep(prefix: String) = BrandStep(
    "$prefix-lock",
    "Khóa DopaDam trong đa nhiệm",
    "Mở màn hình đa nhiệm, nhấn giữ thẻ DopaDam và chọn biểu tượng ổ khóa.",
)

fun brandSteps(brand: PhoneBrand): List<BrandStep> = when (brand) {
    PhoneBrand.XIAOMI -> listOf(
        BrandStep("xiaomi-autostart", "Bật Tự khởi động (Autostart)", "Bảo mật → Ứng dụng → Quyền → Tự khởi động → bật DopaDam."),
        BrandStep("xiaomi-battery", "Tiết kiệm pin: Không giới hạn", "Thông tin ứng dụng → Tiết kiệm pin → Không giới hạn."),
        lockStep("xiaomi"),
    )
    PhoneBrand.SAMSUNG -> listOf(
        BrandStep(
            "samsung-sleep",
            "Không cho ngủ ứng dụng",
            "Cài đặt → Pin → Giới hạn sử dụng trong nền → Ứng dụng không bao giờ ngủ → thêm DopaDam.",
        ),
        BrandStep("samsung-battery", "Pin: Không hạn chế", "Thông tin ứng dụng → Pin → Không hạn chế."),
        lockStep("samsung"),
    )
    PhoneBrand.OPPO -> listOf(
        BrandStep("oppo-autostart", "Tự khởi chạy", "Cài đặt → Ứng dụng → Tự khởi chạy → bật DopaDam."),
        BrandStep("oppo-battery", "Cho phép chạy nền", "Thông tin ứng dụng → Mức dùng pin → bật cho phép hoạt động trong nền."),
        lockStep("oppo"),
    )
    PhoneBrand.VIVO -> listOf(
        BrandStep("vivo-autostart", "Tự khởi động", "Cài đặt → Ứng dụng → Quyền → Tự khởi động → bật DopaDam."),
        BrandStep("vivo-battery", "Dùng pin nền cao", "Cài đặt → Pin → Quản lý tiêu thụ điện nền → DopaDam → Không hạn chế."),
        lockStep("vivo"),
    )
    PhoneBrand.HUAWEI -> listOf(
        BrandStep(
            "huawei-launch",
            "Khởi chạy ứng dụng thủ công",
            "Cài đặt → Pin → Khởi chạy ứng dụng → DopaDam → Quản lý thủ công, bật cả ba mục.",
        ),
        lockStep("huawei"),
    )
    PhoneBrand.OTHER -> emptyList()
}
