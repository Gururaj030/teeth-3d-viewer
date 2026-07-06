package com.guru.teeth3d.web;

import com.guru.teeth3d.model.ScanFile;

import java.time.Instant;

/** What the API returns to the browser about a scan (no on-disk name leaked). */
public record ScanFileDto(
		Long id,
		String originalName,
		String format,
		long sizeBytes,
		Instant uploadedAt) {

	public static ScanFileDto from(ScanFile scan) {
		return new ScanFileDto(
				scan.getId(),
				scan.getOriginalName(),
				scan.getFormat(),
				scan.getSizeBytes(),
				scan.getUploadedAt());
	}
}
