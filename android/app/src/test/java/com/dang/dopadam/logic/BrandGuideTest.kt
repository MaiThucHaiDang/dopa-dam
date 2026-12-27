package com.dang.dopadam.logic

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class BrandGuideTest {
    @Test
    fun detectsTheMakerFromEitherName() {
        assertEquals(PhoneBrand.XIAOMI, detectBrand("Xiaomi", "POCO"))
        assertEquals(PhoneBrand.XIAOMI, detectBrand("unknown", "Redmi"))
        assertEquals(PhoneBrand.SAMSUNG, detectBrand("samsung", "samsung"))
        assertEquals(PhoneBrand.OPPO, detectBrand("realme", "realme"))
        assertEquals(PhoneBrand.OPPO, detectBrand("OnePlus", "OnePlus"))
        assertEquals(PhoneBrand.VIVO, detectBrand("vivo", "iQOO"))
        assertEquals(PhoneBrand.HUAWEI, detectBrand("HUAWEI", "HONOR"))
        assertEquals(PhoneBrand.OTHER, detectBrand("Google", "google"))
    }

    @Test
    fun xiaomiKeepsItsKeysSoTicksSurvive() {
        assertEquals(listOf("xiaomi-autostart", "xiaomi-battery", "xiaomi-lock"), brandSteps(PhoneBrand.XIAOMI).map { it.key })
    }

    @Test
    fun everyKnownMakerHasItsOwnStepsAndOthersHaveNone() {
        assertTrue(brandSteps(PhoneBrand.OTHER).isEmpty())
        val keys = PhoneBrand.entries.flatMap { brandSteps(it) }.map { it.key }
        assertEquals(keys.size, keys.toSet().size)
        for (brand in PhoneBrand.entries - PhoneBrand.OTHER) assertTrue(brandSteps(brand).last().key.endsWith("-lock"))
    }
}
