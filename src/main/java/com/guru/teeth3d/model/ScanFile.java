package com.guru.teeth3d.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

/**
 * Metadata for one uploaded 3D scan. The raw bytes live on disk under
 * {@code storage.location}; this row records where and what they are.
 */
@Entity
@Table(name = "scan_file")
@Getter
@Setter
@NoArgsConstructor
public class ScanFile {

	@Id
	@GeneratedValue(strategy = GenerationType.IDENTITY)
	private Long id;

	/** Name the user's file had at upload time (shown in the gallery). */
	@Column(nullable = false)
	private String originalName;

	/** On-disk name: a UUID plus the original extension. */
	@Column(nullable = false, unique = true)
	private String storedName;

	/** Lower-case extension without the dot: stl, obj, ply, glb, gltf. */
	@Column(nullable = false)
	private String format;

	@Column(nullable = false)
	private String contentType;

	@Column(nullable = false)
	private long sizeBytes;

	@Column(nullable = false)
	private Instant uploadedAt;
}
